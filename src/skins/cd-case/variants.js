/**
 * Os discos da barra: variações de acabamento da mesma skin.
 *
 * `faixa` é o intervalo de espessura do filme fino da iridescência (nm);
 * o grave estica o teto dele e o arco-íris "respira". `holo` é quanto da
 * difração das trilhas entra por cima.
 */
export const VARIANTES = {
  holo: {
    nome: 'Holo',
    cor: '#d8dde4',
    metalness: 1,
    roughness: 0.15,
    iridescence: 1,
    iridescenceIOR: 1.3,
    faixa: [100, 800],
    holo: 0.4,
    adesivos: true,
    miniatura: 'conic-gradient(from 30deg, #ffd6f0, #c8f1ff, #e2ffd2, #fff3c4, #ffd6f0)',
  },
  prata: {
    nome: 'Prata',
    cor: '#c7cbd1',
    metalness: 1,
    roughness: 0.1,
    iridescence: 0.35,
    iridescenceIOR: 1.3,
    faixa: [100, 400],
    holo: 0.2,
    adesivos: false,
    miniatura: 'conic-gradient(from 60deg, #e9ecef, #9aa1a9, #f4f6f8, #a8aeb5, #e9ecef)',
  },
  rosa: {
    nome: 'Rosa',
    cor: '#e3a08a',
    metalness: 1,
    roughness: 0.18,
    iridescence: 0.85,
    iridescenceIOR: 1.22,
    faixa: [320, 900],
    holo: 0.28,
    adesivos: true,
    miniatura: 'conic-gradient(from 10deg, #f6c2a8, #d98a7a, #ffd9c2, #c97a6d, #f6c2a8)',
  },
  opala: {
    nome: 'Opala',
    cor: '#f1eee9',
    metalness: 0.25,
    roughness: 0.32,
    iridescence: 0.9,
    iridescenceIOR: 1.18,
    faixa: [150, 450],
    holo: 0.12,
    adesivos: true,
    miniatura: 'radial-gradient(circle at 35% 35%, #ffffff, #efe9f6 45%, #e3f1f0 70%, #f4ead9)',
  },
}

export const ORDEM_VARIANTES = ['holo', 'prata', 'rosa', 'opala']
