// Leitor do "now playing" do Windows para o Ruido.
//
// Lê o SMTC (System Media Transport Controls) — a mesma fonte que desenha o
// painel de mídia do próprio Windows — e imprime um JSON por linha no
// stdout. O processo principal do Electron faz o spawn, lê as linhas e
// decide o resto: qual sessão vence, como limpar o título, onde buscar a
// letra. Aqui não há regra nenhuma de produto, só tradução de evento.
//
// Protocolo (uma linha = um evento):
//   { "type": "session",   "session": { ...snapshot completo... } }
//   { "type": "removed",   "sessionId": "..." }
//   { "type": "heartbeat", "ts": 1760000000000 }
//   { "type": "error",     "message": "..." }
//
// Sempre o snapshot inteiro da sessão, nunca diff: o lado Node não precisa
// montar estado, e uma linha perdida não deixa nada pela metade.
//
// Códigos de saída:
//   0  stdin fechou (o app que nos abriu morreu ou mandou parar)
//   1  erro inesperado
//   3  Windows anterior ao 1809 — o recurso fica desligado, sem reinício

using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace NoiseNowPlaying;

internal static class Program
{
    const int SaidaSemSuporte = 3;

    static int Main()
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 17763))
        {
            Saida.Erro("windows 10 1809 (build 17763) or later required");
            return SaidaSemSuporte;
        }

        // o app que nos abriu fecha o stdin ao morrer: é o sinal para sair
        // junto, em vez de ficar órfão imprimindo para ninguém
        var fim = new ManualResetEventSlim(false);
        var leitor = new Thread(() =>
        {
            try { while (Console.In.ReadLine() != null) { } } catch { }
            fim.Set();
        }) { IsBackground = true };
        leitor.Start();

        Leitor leitorSmtc;
        try
        {
            leitorSmtc = Leitor.Iniciar();
        }
        catch (Exception e)
        {
            Saida.Erro($"smtc: {e.Message}");
            return 1;
        }

        using var batimento = new Timer(_ => Saida.Batimento(), null, 0, 5000);
        fim.Wait();
        leitorSmtc.Dispose();
        return 0;
    }
}

/// <summary>Escreve no stdout, uma linha por vez, sem intercalar threads.</summary>
internal static class Saida
{
    static readonly object Trava = new();
    static readonly Stream Out = Console.OpenStandardOutput();

    public static void Escrever(Action<Utf8JsonWriter> corpo)
    {
        using var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            corpo(w);
            w.WriteEndObject();
        }
        buffer.WriteByte((byte)'\n');
        lock (Trava)
        {
            try
            {
                buffer.Position = 0;
                buffer.CopyTo(Out);
                Out.Flush();
            }
            catch (IOException)
            {
                // o outro lado fechou o pipe: nada a fazer, o stdin avisa
            }
        }
    }

    public static void Batimento() => Escrever(w =>
    {
        w.WriteString("type", "heartbeat");
        w.WriteNumber("ts", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    });

    public static void Erro(string msg) => Escrever(w =>
    {
        w.WriteString("type", "error");
        w.WriteString("message", msg);
    });

    public static void Removida(string id) => Escrever(w =>
    {
        w.WriteString("type", "removed");
        w.WriteString("sessionId", id);
    });
}

/// <summary>
/// Acompanha todas as sessões do SMTC e emite um snapshot a cada mudança.
/// </summary>
internal sealed class Leitor : IDisposable
{
    readonly GlobalSystemMediaTransportControlsSessionManager _gerente;
    readonly object _trava = new();
    readonly List<Rastreada> _sessoes = new();
    readonly Timer _varredura;
    int _contador;

    Leitor(GlobalSystemMediaTransportControlsSessionManager gerente)
    {
        _gerente = gerente;
        _gerente.SessionsChanged += (_, _) => Sincronizar();
        _gerente.CurrentSessionChanged += (_, _) => EmitirTodas();
        Sincronizar();

        // Nem todo app dispara TimelinePropertiesChanged quando deveria.
        // Uma varredura de 1 s relê só o que é barato (estado e linha do
        // tempo) e emite apenas se algo mudou — é o que garante pausa e
        // seek refletidos em menos de 1,5 s.
        _varredura = new Timer(_ => Varrer(), null, 1000, 1000);
    }

    public static Leitor Iniciar()
    {
        var gerente = GlobalSystemMediaTransportControlsSessionManager.RequestAsync()
            .AsTask().GetAwaiter().GetResult();
        return new Leitor(gerente);
    }

    void Sincronizar()
    {
        IReadOnlyList<GlobalSystemMediaTransportControlsSession> atuais;
        try { atuais = _gerente.GetSessions(); }
        catch (Exception e) { Saida.Erro($"GetSessions: {e.Message}"); return; }

        var novas = new List<Rastreada>();
        var removidas = new List<Rastreada>();
        lock (_trava)
        {
            foreach (var s in atuais)
            {
                if (_sessoes.Any(r => ReferenceEquals(r.Sessao, s) || r.Sessao.Equals(s))) continue;
                var aumid = SeguroTexto(() => s.SourceAppUserModelId);
                // várias abas do navegador têm o mesmo AUMID: o contador é
                // o que separa uma aba da outra
                var r = new Rastreada(s, $"{aumid}#{++_contador}", aumid);
                _sessoes.Add(r);
                novas.Add(r);
            }
            foreach (var r in _sessoes.ToList())
            {
                if (atuais.Any(s => ReferenceEquals(r.Sessao, s) || r.Sessao.Equals(s))) continue;
                _sessoes.Remove(r);
                removidas.Add(r);
            }
        }

        foreach (var r in removidas)
        {
            r.Dispose();
            Saida.Removida(r.Id);
        }
        foreach (var r in novas) r.Ligar();
    }

    void EmitirTodas()
    {
        List<Rastreada> copia;
        lock (_trava) copia = _sessoes.ToList();
        foreach (var r in copia) r.Agendar();
    }

    void Varrer()
    {
        List<Rastreada> copia;
        lock (_trava) copia = _sessoes.ToList();
        foreach (var r in copia) r.ConferirTempo();
    }

    static string SeguroTexto(Func<string> f)
    {
        try { return f() ?? ""; } catch { return ""; }
    }

    public void Dispose()
    {
        _varredura.Dispose();
        lock (_trava)
        {
            foreach (var r in _sessoes) r.Dispose();
            _sessoes.Clear();
        }
    }
}

/// <summary>Uma sessão do SMTC e o que já foi enviado dela.</summary>
internal sealed class Rastreada : IDisposable
{
    public readonly GlobalSystemMediaTransportControlsSession Sessao;
    public readonly string Id;
    readonly string _app;

    readonly object _trava = new();
    Timer? _agendado;
    bool _encerrada;

    // propriedades de mídia são assíncronas e caras (a capa é um stream):
    // relidas só quando o SMTC avisa que mudaram
    string _titulo = "", _artista = "", _album = "";
    string? _capaHash, _capaEnviada;
    string? _capaBase64, _capaMime;
    bool _midiaSuja = true;

    // a última assinatura de tempo emitida, para a varredura não repetir
    string _ultimaAssinatura = "";

    public Rastreada(GlobalSystemMediaTransportControlsSession s, string id, string app)
    {
        Sessao = s;
        Id = id;
        _app = app;
    }

    public void Ligar()
    {
        Sessao.MediaPropertiesChanged += AoMudarMidia;
        Sessao.PlaybackInfoChanged += AoMudar;
        Sessao.TimelinePropertiesChanged += AoMudar;
        Agendar();
    }

    void AoMudarMidia(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs a)
    {
        lock (_trava) _midiaSuja = true;
        Agendar();
    }

    void AoMudar(GlobalSystemMediaTransportControlsSession s, object a) => Agendar();

    /// <summary>
    /// Junta rajadas: troca de faixa dispara os três eventos quase juntos, e
    /// três snapshots iguais em sequência seriam só ruído no pipe.
    /// </summary>
    public void Agendar()
    {
        lock (_trava)
        {
            if (_encerrada) return;
            _agendado ??= new Timer(_ => Emitir(), null, Timeout.Infinite, Timeout.Infinite);
            _agendado.Change(60, Timeout.Infinite);
        }
    }

    /// <summary>Releitura barata de estado e tempo; emite só se mudou.</summary>
    public void ConferirTempo()
    {
        try
        {
            var assinatura = AssinaturaTempo(Ler());
            string anterior;
            lock (_trava) anterior = _ultimaAssinatura;
            if (assinatura != anterior) Agendar();
        }
        catch { /* sessão sumindo: o SessionsChanged cuida */ }
    }

    record struct Tempo(string Status, long PosicaoMs, long DuracaoMs, long AtualizadoEm, double Taxa);

    Tempo Ler()
    {
        var info = Sessao.GetPlaybackInfo();
        var t = Sessao.GetTimelineProperties();

        var status = info.PlaybackStatus switch
        {
            GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing => "playing",
            GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused => "paused",
            GlobalSystemMediaTransportControlsSessionPlaybackStatus.Changing => "changing",
            _ => "stopped",
        };

        var posicao = (long)(t.Position - t.StartTime).TotalMilliseconds;
        var duracao = (long)(t.EndTime - t.StartTime).TotalMilliseconds;

        // Sem linha do tempo, o LastUpdatedTime vem como MinValue — um
        // carimbo de 1601 que, extrapolado, jogaria a letra para o fim da
        // música. Zero diz ao outro lado "não confie".
        var atualizado = t.LastUpdatedTime.Year < 2000 ? 0 : t.LastUpdatedTime.ToUnixTimeMilliseconds();

        var taxa = info.PlaybackRate ?? 1.0;
        if (!(taxa > 0) || double.IsNaN(taxa)) taxa = 1.0;

        return new Tempo(status, Math.Max(0, posicao), Math.Max(0, duracao), atualizado, taxa);
    }

    static string AssinaturaTempo(Tempo t) =>
        $"{t.Status}|{t.PosicaoMs}|{t.DuracaoMs}|{t.AtualizadoEm}|{t.Taxa}";

    void Emitir()
    {
        try
        {
            bool reler;
            lock (_trava) { if (_encerrada) return; reler = _midiaSuja; _midiaSuja = false; }
            if (reler) LerMidia();

            var t = Ler();
            string? capaBase64 = null;
            string titulo, artista, album;
            string? capaHash, capaMime;
            lock (_trava)
            {
                _ultimaAssinatura = AssinaturaTempo(t);
                titulo = _titulo; artista = _artista; album = _album;
                capaHash = _capaHash; capaMime = _capaMime;
                // a capa vai uma vez por hash: depois disso só o hash viaja
                if (_capaHash != null && _capaHash != _capaEnviada)
                {
                    capaBase64 = _capaBase64;
                    _capaEnviada = _capaHash;
                }
            }

            Saida.Escrever(w =>
            {
                w.WriteString("type", "session");
                w.WriteStartObject("session");
                w.WriteString("sessionId", Id);
                w.WriteString("app", _app);
                w.WriteString("title", titulo);
                w.WriteString("artist", artista);
                if (album.Length > 0) w.WriteString("album", album);
                w.WriteString("status", t.Status);
                w.WriteNumber("positionMs", t.PosicaoMs);
                w.WriteNumber("durationMs", t.DuracaoMs);
                w.WriteNumber("lastUpdatedAt", t.AtualizadoEm);
                w.WriteNumber("playbackRate", t.Taxa);
                if (capaHash != null) w.WriteString("artworkHash", capaHash);
                if (capaBase64 != null)
                {
                    w.WriteString("artworkBase64", capaBase64);
                    w.WriteString("artworkMime", capaMime ?? "image/jpeg");
                }
                w.WriteEndObject();
            });
        }
        catch (Exception e)
        {
            Saida.Erro($"{Id}: {e.Message}");
        }
    }

    void LerMidia()
    {
        GlobalSystemMediaTransportControlsSessionMediaProperties p;
        try
        {
            p = Sessao.TryGetMediaPropertiesAsync().AsTask().GetAwaiter().GetResult();
        }
        catch (Exception e)
        {
            Saida.Erro($"{Id} media: {e.Message}");
            return;
        }

        string? hash = null, base64 = null, mime = null;
        try
        {
            if (p.Thumbnail != null)
            {
                using var s = p.Thumbnail.OpenReadAsync().AsTask().GetAwaiter().GetResult();
                mime = string.IsNullOrEmpty(s.ContentType) ? "image/jpeg" : s.ContentType;
                // capa de 2 MB já é exagero para um ícone de 32 px
                var tamanho = (uint)Math.Min(s.Size, 2 * 1024 * 1024);
                if (tamanho > 0)
                {
                    var buffer = new Windows.Storage.Streams.Buffer(tamanho);
                    var lido = s.ReadAsync(buffer, tamanho, InputStreamOptions.None).AsTask().GetAwaiter().GetResult();
                    var bytes = new byte[lido.Length];
                    using (var r = DataReader.FromBuffer(lido)) r.ReadBytes(bytes);
                    hash = Convert.ToHexString(SHA1.HashData(bytes))[..16].ToLowerInvariant();
                    base64 = Convert.ToBase64String(bytes);
                }
            }
        }
        catch
        {
            // capa é enfeite: sem ela a faixa sai do mesmo jeito
        }

        lock (_trava)
        {
            _titulo = p.Title ?? "";
            _artista = p.Artist ?? "";
            _album = p.AlbumTitle ?? "";
            _capaHash = hash;
            _capaBase64 = base64;
            _capaMime = mime;
        }
    }

    public void Dispose()
    {
        lock (_trava)
        {
            if (_encerrada) return;
            _encerrada = true;
            _agendado?.Dispose();
            _agendado = null;
        }
        try
        {
            Sessao.MediaPropertiesChanged -= AoMudarMidia;
            Sessao.PlaybackInfoChanged -= AoMudar;
            Sessao.TimelinePropertiesChanged -= AoMudar;
        }
        catch { }
    }
}
