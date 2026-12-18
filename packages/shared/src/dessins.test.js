import { describe, it, expect } from 'vitest'
import {
  versGeoJson,
  depuisGeoJson,
  longueurM,
  surfaceM2,
  centreObjet,
  translater,
  insererSommet,
  retirerSommet,
  deplacerSommet,
  problemeForme,
  mesureObjet,
  operationCreation,
  operationForme,
  operationRetrait,
  couleurCalque,
} from './dessins.js'

// Un carré d'environ 200 m de côté autour de (50.3934, 5.5382), comme dans supabase/tests/objets_carte.sql.
const CARRE = [
  [50.3925, 5.5368],
  [50.3925, 5.5396],
  [50.3943, 5.5396],
  [50.3943, 5.5368],
]
const LIGNE = [
  [50.3934, 5.5368],
  [50.3934, 5.5396],
]

describe('GeoJSON', () => {
  it('écrit en [lon, lat] et referme la zone', () => {
    expect(versGeoJson('point', [[50.39, 5.53]])).toEqual({ type: 'Point', coordinates: [5.53, 50.39] })
    expect(versGeoJson('ligne', LIGNE).coordinates).toHaveLength(2)
    const z = versGeoJson('zone', CARRE)
    expect(z.type).toBe('Polygon')
    expect(z.coordinates[0]).toHaveLength(5)
    expect(z.coordinates[0][0]).toEqual(z.coordinates[0][4])
  })
  it('relit ce qu’il écrit (aller-retour)', () => {
    for (const [nature, s] of [['point', [CARRE[0]]], ['ligne', LIGNE], ['zone', CARRE]]) {
      expect(depuisGeoJson(versGeoJson(nature, s))).toEqual(s)
    }
  })
  it('renvoie [] pour une forme illisible', () => {
    expect(depuisGeoJson(null)).toEqual([])
    expect(depuisGeoJson({ type: 'Polygon' })).toEqual([])
  })
})

describe('mesures', () => {
  it('ligne de ~200 m, carré de ~4 ha', () => {
    expect(longueurM(LIGNE)).toBeGreaterThan(190)
    expect(longueurM(LIGNE)).toBeLessThan(205)
    expect(surfaceM2(CARRE)).toBeGreaterThan(38000)
    expect(surfaceM2(CARRE)).toBeLessThan(41000)
    expect(longueurM(CARRE, true)).toBeGreaterThan(longueurM(CARRE))
    expect(mesureObjet('zone', CARRE)).toMatch(/ha · tour/)
    expect(mesureObjet('point', [CARRE[0]])).toBe('')
  })
  it('milieu d’une ligne, centre d’une zone', () => {
    const m = centreObjet('ligne', LIGNE)
    expect(m[0]).toBeCloseTo(50.3934, 6)
    expect(m[1]).toBeCloseTo(5.5382, 6)
    const c = centreObjet('zone', CARRE)
    expect(c[0]).toBeCloseTo(50.3934, 6)
    expect(centreObjet('point', [])).toBeNull()
  })
})

describe('édition des sommets', () => {
  it('translate tout l’objet', () => {
    const t = translater(LIGNE, 0.001, -0.002)
    expect(t[1][0]).toBeCloseTo(50.3944, 7)
    expect(t[1][1]).toBeCloseTo(5.5376, 7)
  })
  it('insère au milieu d’un côté, y compris le côté de fermeture d’une zone', () => {
    expect(insererSommet(LIGNE, 0)).toHaveLength(3)
    const z = insererSommet(CARRE, 3)
    expect(z).toHaveLength(5)
    expect(z[4][1]).toBeCloseTo(5.5368, 7)
  })
  it('refuse de descendre sous le minimum', () => {
    expect(retirerSommet('ligne', LIGNE, 0)).toBeNull()
    expect(retirerSommet('zone', CARRE, 0)).toHaveLength(3)
    expect(retirerSommet('zone', CARRE.slice(0, 3), 0)).toBeNull()
  })
  it('déplace un sommet', () => {
    expect(deplacerSommet(LIGNE, 1, [1, 2])[1]).toEqual([1, 2])
  })
})

describe('problemeForme', () => {
  it('accepte les formes valides', () => {
    expect(problemeForme('point', [CARRE[0]])).toBeNull()
    expect(problemeForme('ligne', LIGNE)).toBeNull()
    expect(problemeForme('zone', CARRE)).toBeNull()
  })
  it('refuse trop peu de points, un nœud papillon, une nature inconnue', () => {
    expect(problemeForme('ligne', [LIGNE[0]])).toMatch(/deux points/)
    expect(problemeForme('zone', CARRE.slice(0, 2))).toMatch(/trois coins/)
    expect(problemeForme('zone', [CARRE[0], CARRE[2], CARRE[1], CARRE[3]])).toMatch(/se croise/)
    expect(problemeForme('cercle', CARRE)).toMatch(/inconnue/)
  })
})

describe('opérations', () => {
  const objet = { id: 'o1', nature: 'zone', libelle: 'Périmètre' }
  it('création : id posé, symbole réservé aux points', () => {
    const op = operationCreation({ id: 'x', contexteId: 'c', incidentId: 'i', nature: 'zone', calque: 'perimetres', libelle: 'P', symbole: 'infra_pma', sommets: CARRE })
    expect(op.nature).toBe('insert')
    expect(op.table).toBe('objets_carte')
    expect(op.champs.id).toBe('x')
    expect(op.champs.symbole).toBeNull()
    expect(op.champs.geometrie.type).toBe('Polygon')
  })
  it('forme et retrait : des mises à jour ciblées', () => {
    expect(operationForme(objet, CARRE)).toMatchObject({ nature: 'update', id: 'o1', champs: { geometrie: { type: 'Polygon' } } })
    expect(Object.keys(operationRetrait(objet).champs)).toEqual(['retire_le'])
  })
  it('couleur de repli pour un calque inconnu', () => {
    expect(couleurCalque('inconnu')).toBe(couleurCalque('annotations'))
  })
})
