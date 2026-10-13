/**
 * O ícone de onde a música vem. Traço só, na cor do texto — nada de logo
 * de marca: é um sinal de "qual app", não publicidade dele.
 */
const DESENHOS = {
  spotify: (
    <>
      <circle cx="8" cy="8" r="6.5" />
      <path d="M4.6 6.3c2.3-.7 4.8-.5 6.9.6M5 8.6c1.9-.5 3.8-.3 5.5.5M5.4 10.8c1.4-.3 2.8-.2 4 .4" />
    </>
  ),
  browser: (
    <>
      <circle cx="8" cy="8" r="6.5" />
      <path d="M1.5 8h13M8 1.5c2 2 2 11 0 13M8 1.5c-2 2-2 11 0 13" />
    </>
  ),
  vlc: <path d="M6.2 2.5h3.6l3.4 10H2.8zM4.4 8h7.2M2 13.5h12" />,
  note: (
    <>
      <path d="M6 12V3.5l7-1.5v8.5" />
      <circle cx="4.3" cy="12" r="1.8" />
      <circle cx="11.3" cy="10.5" r="1.8" />
    </>
  ),
}

export default function SourceIcon({ kind }) {
  const d = DESENHOS[kind] || DESENHOS.note
  return (
    <svg className="np-icone" viewBox="0 0 16 16" width="11" height="11" fill="none"
      stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  )
}
