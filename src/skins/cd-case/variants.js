/**
 * Os discos da barra: variações de acabamento da mesma skin.
 *
 * `ambiente` é quanto do ambiente o metal reflete: no Holo, pouco — a base
 * escura é o que faz as faixas de arco-íris e os adesivos saltarem.
 * `faixa` é o intervalo de espessura do filme fino da iridescência (nm);
 * o grave estica o teto dele e o arco-íris "respira". `holo` é quanto da
 * difração das trilhas entra por cima.
 */
export const VARIANTES = {
  holo: {
    nome: 'Holo',
    cor: '#141419',          // base quase preta: o arco-íris aparece em faixas
    metalness: 0.9,
    roughness: 0.3,
    iridescence: 0,
    ambiente: 0.45,           // quanto do ambiente o metal reflete
    iridescenceIOR: 1.3,
    faixa: [100, 800],
    holo: 0.9,
    adesivos: true,
    miniatura: 'conic-gradient(from 20deg, #15151c 0 12%, #7a5cff 18%, #15151c 26% 52%, #3ee0c8 60%, #ff7ab8 66%, #15151c 74% 100%)',
  },
  prata: {
    nome: 'Prata',
    cor: '#c7cbd1',
    metalness: 1,
    roughness: 0.1,
    iridescence: 0.35,
    iridescenceIOR: 1.3,
    faixa: [100, 400],
    holo: 0.75,
    ambiente: 1.2,
    adesivos: false,
    miniatura: 'conic-gradient(from 60deg, #e9ecef, #9aa1a9, #f4f6f8, #a8aeb5, #e9ecef)',
  },
  rosa: {
    nome: 'Rosa',
    cor: '#7d4a46',
    metalness: 1,
    roughness: 0.2,
    iridescence: 0.85,
    iridescenceIOR: 1.22,
    faixa: [320, 900],
    holo: 0.8,
    ambiente: 0.8,
    adesivos: true,
    miniatura: 'conic-gradient(from 10deg, #6e3f3c, #c98a7a, #5a3533, #e6b0a0, #6e3f3c)',
  },
  opala: {
    nome: 'Opala',
    cor: '#f1eee9',
    metalness: 0.25,
    roughness: 0.32,
    iridescence: 0.9,
    iridescenceIOR: 1.18,
    faixa: [150, 450],
    holo: 0.35,
    ambiente: 1,
    adesivos: true,
    miniatura: 'radial-gradient(circle at 35% 35%, #ffffff, #efe9f6 45%, #e3f1f0 70%, #f4ead9)',
  },
}

export const ORDEM_VARIANTES = ['holo', 'prata', 'rosa', 'opala']
