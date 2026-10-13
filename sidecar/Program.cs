// Noise — leitor do "now playing" do Windows.
//
// Lê o SMTC (System Media Transport Controls), a mesma fonte que desenha o
// painel de mídia do próprio Windows, e escreve um JSON por linha no
// stdout. O processo principal do Electron inicia este exe sozinho, lê as
// linhas e decide o resto: qual sessão vence, como limpar o título, onde
// buscar a letra. Aqui não há regra de produto, só tradução de evento.
//
// Teste isolado: rode o .exe num terminal, toque algo no YouTube ou no
// Spotify e veja as linhas chegando. Ctrl+C encerra.
//
// Protocolo (uma linha = um evento):
//   { "type": "session",   "session": { ...snapshot completo... } }
//   { "type": "sessions",  "ids": ["Chrome#1", "Spotify.exe#2"] }
//   { "type": "removed",   "sessionId": "..." }
//   { "type": "current",   "app": "Spotify.exe" }
//   { "type": "heartbeat", "ts": 1760000000000 }
//   { "type": "error",     "message": "..." }
//
// Sempre o snapshot inteiro da sessão, nunca diff: o lado Node não precisa
// montar estado, e uma linha perdida não deixa nada pela metade. Nada além
// de JSON vai para o stdout — mensagem de depuração vai para o stderr.
//
// Códigos de saída:
//   0  o processo pai (--parent <pid>) morreu
//   1  erro inesperado
//   2  SMTC indisponível (Windows anterior ao 1809, edição N…): o Noise não
//      reinicia o sidecar nesse caso

using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace NoiseNowPlaying;

internal static class Program
{
    const int SaidaSemSmtc = 2;

    // Campos ESTÁTICOS: com o manager numa variável local, o GC pode coletar
    // o objeto e os eventos param de chegar depois de um tempo.
    static GlobalSystemMediaTransportControlsSessionManager _manager = null!;
    static Leitor _leitor = null!;
    static Timer? _batimento;
    static Timer? _vigiaPai;

    static async Task<int> Main(string[] args)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 17763))
        {
            Saida.Erro("windows 10 1809 (build 17763) or later required");
            return SaidaSemSmtc;
        }

        try
        {
            _manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        }
        catch (Exception e)
        {
            Saida.Erro($"RequestAsync failed: {e.Message}");
            return SaidaSemSmtc;
        }

        _leitor = new Leitor(_manager);
        _batimento = new Timer(_ => Saida.Batimento(), null, 0, 5000);
        VigiarPai(args);

        // Sem isto o Main termina e o processo fecha antes de qualquer evento.
        await Task.Delay(Timeout.Infinite);
        return 0;
    }

    /// <summary>
    /// `--parent &lt;pid&gt;`: sai quando o Noise sair.
    ///
    /// O Noise mata o sidecar no before-quit, mas um Noise que morre de
    /// repente (crash, Gerenciador de Tarefas) não chega lá. Sem esta
    /// vigia, o sidecar ficaria órfão imprimindo para ninguém.
    /// </summary>
    static void VigiarPai(string[] args)
    {
        var i = Array.IndexOf(args, "--parent");
        if (i < 0 || i + 1 >= args.Length || !int.TryParse(args[i + 1], out var pid)) return;

        Process pai;
        try { pai = Process.GetProcessById(pid); }
        catch { Environment.Exit(0); return; }

        _vigiaPai = new Timer(_ =>
        {
            try { if (!pai.HasExited) return; } catch { }
            Environment.Exit(0);
        }, null, 2000, 2000);
    }
}

/// <summary>Escreve no stdout em UTF-8, uma linha por vez, sem intercalar threads.</summary>
internal static class Saida
{
    static readonly object Trava = new();
    static readonly StreamWriter Out = new(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

    public static void Escrever(Action<Utf8JsonWriter> corpo)
    {
        string linha;
        using (var buffer = new MemoryStream())
        {
            using (var w = new Utf8JsonWriter(buffer))
            {
                w.WriteStartObject();
                corpo(w);
                w.WriteEndObject();
            }
            linha = Encoding.UTF8.GetString(buffer.ToArray());
        }
        lock (Trava)
        {
            try { Out.WriteLine(linha); }
            catch (IOException) { /* o outro lado fechou o pipe */ }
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

    public static void Lista(IEnumerable<string> ids) => Escrever(w =>
    {
        w.WriteString("type", "sessions");
        w.WriteStartArray("ids");
        foreach (var id in ids) w.WriteStringValue(id);
        w.WriteEndArray();
    });

    public static void Atual(string? app) => Escrever(w =>
    {
        w.WriteString("type", "current");
        if (app != null) w.WriteString("app", app);
    });
}

/// <summary>
/// Acompanha todas as sessões do SMTC e emite um snapshot a cada mudança.
/// </summary>
internal sealed class Leitor
{
    readonly GlobalSystemMediaTransportControlsSessionManager _gerente;
    readonly object _trava = new();
    readonly List<Rastreada> _sessoes = new();
    readonly Timer _varredura;
    int _contador;

    public Leitor(GlobalSystemMediaTransportControlsSessionManager gerente)
    {
        _gerente = gerente;
        _gerente.SessionsChanged += (_, _) => Sincronizar();
        _gerente.CurrentSessionChanged += (m, _) =>
        {
            try { Saida.Atual(m.GetCurrentSession()?.SourceAppUserModelId); } catch { }
        };
        Sincronizar();

        // Nem todo app dispara TimelinePropertiesChanged quando deveria.
        // Uma varredura de 1 s relê o que é barato (estado e linha do tempo)
        // e emite só se algo relevante mudou — é o que garante pausa e seek
        // refletidos em menos de 1,5 s.
        _varredura = new Timer(_ => Varrer(), null, 1000, 1000);
    }

    static bool Mesma(GlobalSystemMediaTransportControlsSession a, GlobalSystemMediaTransportControlsSession b)
    {
        try { return ReferenceEquals(a, b) || a.Equals(b); } catch { return false; }
    }

    /// <summary>
    /// Confere a lista de sessões: liga as novas, desliga as que sumiram e
    /// manda a lista completa (o Noise descarta o que não estiver nela).
    ///
    /// Várias abas do Chrome têm o MESMO AppUserModelId, por isso o id é
    /// `AUMID#n`. O `n` é um contador que a sessão guarda pela vida inteira,
    /// e não a posição dela na lista: com a posição, fechar uma aba mudaria
    /// o id das abas seguintes, e o Noise as veria como sessões novas.
    /// </summary>
    void Sincronizar()
    {
        IReadOnlyList<GlobalSystemMediaTransportControlsSession> atuais;
        try { atuais = _gerente.GetSessions(); }
        catch (Exception e) { Saida.Erro($"GetSessions: {e.Message}"); return; }

        var novas = new List<Rastreada>();
        var removidas = new List<Rastreada>();
        List<string> ids;
        lock (_trava)
        {
            foreach (var s in atuais)
            {
                if (_sessoes.Any(r => Mesma(r.Sessao, s))) continue;
                string aumid;
                try { aumid = s.SourceAppUserModelId ?? ""; } catch { aumid = ""; }
                var r = new Rastreada(s, $"{aumid}#{++_contador}", aumid);
                _sessoes.Add(r);
                novas.Add(r);
            }
            foreach (var r in _sessoes.ToList())
            {
                if (atuais.Any(s => Mesma(r.Sessao, s))) continue;
                _sessoes.Remove(r);
                removidas.Add(r);
            }
            ids = _sessoes.Select(r => r.Id).ToList();
        }

        foreach (var r in removidas)
        {
            r.Dispose();
            Saida.Removida(r.Id);
        }
        foreach (var r in novas) r.Ligar();
        Saida.Lista(ids);
    }

    void Varrer()
    {
        List<Rastreada> copia;
        lock (_trava) copia = _sessoes.ToList();
        foreach (var r in copia) r.ConferirTempo();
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

    // a última chave emitida: o que não mudou não sai de novo
    string? _ultimaChave;

    public Rastreada(GlobalSystemMediaTransportControlsSession s, string id, string app)
    {
        Sessao = s;
        Id = id;
        _app = app;
    }

    public void Ligar()
    {
        Sessao.MediaPropertiesChanged += AoMudarMidia;
        Sessao.PlaybackInfoChanged += AoMudarPlayback;
        Sessao.TimelinePropertiesChanged += AoMudarTempo;
        Agendar();
    }

    void AoMudarMidia(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs a)
    {
        lock (_trava) _midiaSuja = true;
        Agendar();
    }

    void AoMudarPlayback(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs a) => Agendar();
    void AoMudarTempo(GlobalSystemMediaTransportControlsSession s, TimelinePropertiesChangedEventArgs a) => Agendar();

    /// <summary>
    /// Junta rajadas: troca de faixa dispara os três eventos quase juntos, e
    /// três snapshots iguais em sequência seriam só lixo no pipe.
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

    /// <summary>Releitura barata de estado e tempo; agenda emissão só se mudou.</summary>
    public void ConferirTempo()
    {
        try
        {
            var t = Ler();
            string? chaveMidia;
            lock (_trava) chaveMidia = _ultimaChave == null ? null : ChaveMidia();
            if (chaveMidia == null) return;
            string? anterior;
            lock (_trava) anterior = _ultimaChave;
            if (Chave(chaveMidia, t) != anterior) Agendar();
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

    string ChaveMidia() => $"{_titulo}|{_artista}|{_album}|{_capaHash}";

    /// <summary>
    /// O que conta como "mudou".
    ///
    /// Pausado, o Spotify republica o mesmo snapshot a cada ~4,5 s com só o
    /// LastUpdatedTime diferente — ruído puro de IPC, então fora de
    /// "playing" o carimbo não entra na chave. Tocando, entra: mesma
    /// posição com carimbo novo é informação (a posição parou), e o Noise
    /// precisa dela para desconfiar da linha do tempo.
    /// </summary>
    static string Chave(string midia, Tempo t) =>
        $"{midia}|{t.Status}|{t.PosicaoMs}|{t.DuracaoMs}|{t.Taxa}|{(t.Status == "playing" ? t.AtualizadoEm : 0)}";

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
                var chave = Chave(ChaveMidia(), t);
                if (chave == _ultimaChave) return;   // dedupe
                _ultimaChave = chave;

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
            // uma sessão com problema não derruba o processo inteiro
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
            Sessao.PlaybackInfoChanged -= AoMudarPlayback;
            Sessao.TimelinePropertiesChanged -= AoMudarTempo;
        }
        catch { }
    }
}
