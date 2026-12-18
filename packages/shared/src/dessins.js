/**
 * Objets dessinés sur la carte tactique (table `objets_carte`, 18/12/2026).
 *
 * Repris de l'Implantation d'Eventware (geometrie.js, calques.jsx), en plus simple : pas d'objets à l'échelle,
 * pas de réseaux, pas de métré. Un objet est un point à symbole, une ligne ou une zone, rangé dans un calque.
 *
 * Code pur, sans Leaflet ni Supabase (testé par Vitest). Les sommets circulent en [lat, lon], comme Leaflet les
 * veut ; la base les garde en GeoJSON ([lon, lat]) et recontrôle tout (voir la migration).
 */
import { distanceM, surfaceContourM2, contourSeCroise, libelleDistance, libelleSurface } from './geo.js'

/** Les calques : un filtre d'affichage à cocher, une couleur chacun. Proposition, à ajuster avec Ren. */
export const CALQUES_DESSIN = [
  { cle: 'perimetres', libelle: 'Périmètres', couleur: '#b91c1c', exemple: 'périmètre, secteur, zone de recherche' },
  { cle: 'circulation', libelle: 'Circulation', couleur: '#ea580c', exemple: 'barrage, déviation, itinéraire' },
  { cle: 'secours', libelle: 'Secours', couleur: '#15803d', exemple: 'PMA, PRV, accès des secours' },
  { cle: 'population', libelle: 'Population', couleur: '#2563eb', exemple: 'rassemblement, accueil, évacuation' },
  { cle: 'logistique', libelle: 'Logistique', couleur: '#475569', exemple: 'dépôt, stationnement, ravitaillement' },
  { cle: 'dangers', libelle: 'Dangers', couleur: '#7c2d12', exemple: 'fuite, effondrement, nappe' },
  { cle: 'annotations', libelle: 'Annotations', couleur: '#7c3aed', exemple: 'tout le reste' },
]
export const COULEUR_CALQUE_DESSIN = Object.fromEntries(CALQUES_DESSIN.map((c) => [c.cle, c.couleur]))
export const LIBELLE_CALQUE_DESSIN = Object.fromEntries(CALQUES_DESSIN.map((c) => [c.cle, c.libelle]))
export const couleurCalque = (cle) => COULEUR_CALQUE_DESSIN[cle] ?? COULEUR_CALQUE_DESSIN.annotations

export const NATURES_DESSIN = {
  point: { libelle: 'Point', minimum: 1, maximum: 1, geojson: 'Point' },
  ligne: { libelle: 'Ligne', minimum: 2, maximum: 200, geojson: 'LineString' },
  zone: { libelle: 'Zone', minimum: 3, maximum: 200, geojson: 'Polygon' },
}

/** Calque proposé à la création, selon l'outil. */
export const CALQUE_PAR_DEFAUT = { point: 'secours', ligne: 'circulation', zone: 'perimetres' }

const arrondi = (x) => Math.round(Number(x) * 1e7) / 1e7
const ll = ([lat, lon]) => ({ lat, lon })

/** Sommets [[lat, lon]] → GeoJSON de la nature. Une zone est refermée ici. */
export function versGeoJson(nature, sommets) {
  const c = sommets.map(([lat, lon]) => [arrondi(lon), arrondi(lat)])
  if (nature === 'point') return { type: 'Point', coordinates: c[0] }
  if (nature === 'ligne') return { type: 'LineString', coordinates: c }
  return { type: 'Polygon', coordinates: [[...c, c[0]]] }
}

/** GeoJSON → sommets [[lat, lon]] (zone : sans le point de fermeture). Forme illisible : []. */
export function depuisGeoJson(g) {
  if (!g || !Array.isArray(g.coordinates)) return []
  const inv = ([lon, lat]) => [Number(lat), Number(lon)]
  if (g.type === 'Point') return [inv(g.coordinates)]
  if (g.type === 'LineString') return g.coordinates.map(inv)
  if (g.type === 'Polygon') {
    const anneau = (g.coordinates[0] ?? []).map(inv)
    const [a, z] = [anneau[0], anneau[anneau.length - 1]]
    if (anneau.length > 1 && a[0] === z[0] && a[1] === z[1]) anneau.pop()
    return anneau
  }
  return []
}

/** Longueur d'une ligne en mètres (haversine, segment par segment). Zone : `ferme` ajoute le dernier côté. */
export function longueurM(sommets, ferme = false) {
  let total = 0
  for (let i = 1; i < sommets.length; i++) total += distanceM(ll(sommets[i - 1]), ll(sommets[i]))
  if (ferme && sommets.length > 2) total += distanceM(ll(sommets[sommets.length - 1]), ll(sommets[0]))
  return total
}

export function surfaceM2(sommets) {
  return surfaceContourM2(sommets.map(ll))
}

/** Point où poser l'étiquette : le point, le milieu (en longueur) d'une ligne, le centre moyen d'une zone. */
export function centreObjet(nature, sommets) {
  if (!sommets.length) return null
  if (nature === 'point' || sommets.length === 1) return sommets[0]
  if (nature === 'zone') {
    return [sommets.reduce((s, p) => s + p[0], 0) / sommets.length, sommets.reduce((s, p) => s + p[1], 0) / sommets.length]
  }
  const moitie = longueurM(sommets) / 2
  let parcouru = 0
  for (let i = 1; i < sommets.length; i++) {
    const d = distanceM(ll(sommets[i - 1]), ll(sommets[i]))
    if (parcouru + d >= moitie && d > 0) {
      const t = (moitie - parcouru) / d
      const [a, b] = [sommets[i - 1], sommets[i]]
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    }
    parcouru += d
  }
  return sommets[sommets.length - 1]
}

/** Tout l'objet décalé (glisser une ligne ou une zone entière). */
export function translater(sommets, dLat, dLon) {
  return sommets.map(([lat, lon]) => [lat + dLat, lon + dLon])
}

/** Un sommet ajouté après l'indice `i` (milieu du côté i → i+1, ou de la fermeture pour une zone). */
export function insererSommet(sommets, i) {
  const a = sommets[i]
  const b = sommets[(i + 1) % sommets.length]
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  return [...sommets.slice(0, i + 1), m, ...sommets.slice(i + 1)]
}

/** Un sommet retiré, sauf s'il en resterait trop peu pour la nature (renvoie alors null). */
export function retirerSommet(nature, sommets, i) {
  if (sommets.length - 1 < NATURES_DESSIN[nature].minimum) return null
  return sommets.filter((_, k) => k !== i)
}

export function deplacerSommet(sommets, i, p) {
  return sommets.map((x, k) => (k === i ? p : x))
}

/** Pourquoi la forme serait refusée par la base, en clair ; null si elle passe. */
export function problemeForme(nature, sommets) {
  const n = NATURES_DESSIN[nature]
  if (!n) return 'Nature inconnue.'
  if (sommets.length < n.minimum) {
    return nature === 'ligne' ? 'Touche au moins deux points.' : nature === 'zone' ? 'Touche au moins trois coins.' : 'Touche la carte pour placer le point.'
  }
  if (sommets.length > n.maximum) return `${n.maximum} points au plus.`
  if (sommets.some(([lat, lon]) => !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180))) return 'Coordonnées hors limites.'
  if (nature === 'ligne') {
    const l = longueurM(sommets)
    if (l < 1) return 'Ligne trop courte (1 m au moins).'
    if (l > 100000) return 'Ligne trop longue (100 km au plus).'
  }
  if (nature === 'zone') {
    if (contourSeCroise(sommets.map(ll))) return 'Le contour se croise : touche les coins dans l’ordre du tour, ou déplace un coin.'
    const s = surfaceM2(sommets)
    if (s < 1) return 'Zone trop petite.'
    if (s > 500000000) return 'Zone trop grande (500 km² au plus).'
  }
  return null
}

/** « 240 m », « 1,2 ha · tour 480 m » : la mesure d'un objet, à afficher. */
export function mesureObjet(nature, sommets) {
  if (nature === 'ligne') return libelleDistance(longueurM(sommets))
  if (nature === 'zone') return `${libelleSurface(surfaceM2(sommets))} · tour ${libelleDistance(longueurM(sommets, true))}`
  return ''
}

/** Une ligne lue en base → objet prêt pour la carte ({ ...ligne, sommets }). */
export function lireObjet(ligne) {
  return { ...ligne, sommets: depuisGeoJson(ligne.geometrie) }
}

/* ------------------------------------------------------------------ */
/* Opérations d'écriture : le format de `ecrire()` (EditionCarte.jsx)  */

/** L'id est posé ici : la file hors ligne du Terrain le garde d'un renvoi à l'autre (pas de doublon). */
export function operationCreation({ id, contexteId, incidentId, nature, calque, libelle, description = null, symbole = null, sommets }) {
  return {
    nature: 'insert',
    table: 'objets_carte',
    libelle: `${NATURES_DESSIN[nature].libelle} « ${libelle} »`,
    champs: {
      id,
      contexte_id: contexteId,
      incident_id: incidentId,
      nature,
      calque,
      libelle,
      description: description || null,
      symbole: nature === 'point' ? symbole || null : null,
      geometrie: versGeoJson(nature, sommets),
    },
  }
}

export function operationForme(objet, sommets) {
  return {
    nature: 'update',
    table: 'objets_carte',
    id: objet.id,
    libelle: `${objet.libelle} déplacé`,
    champs: { geometrie: versGeoJson(objet.nature, sommets) },
  }
}

export function operationProprietes(objet, { calque, libelle, description, symbole }) {
  return {
    nature: 'update',
    table: 'objets_carte',
    id: objet.id,
    libelle: `${libelle} modifié`,
    champs: { calque, libelle, description: description || null, symbole: objet.nature === 'point' ? symbole || null : null },
  }
}

export function operationRetrait(objet) {
  return {
    nature: 'update',
    table: 'objets_carte',
    id: objet.id,
    libelle: `${objet.libelle} retiré`,
    // L'heure est reposée par la base (horloge du serveur) : seule la présence compte.
    champs: { retire_le: new Date().toISOString() },
  }
}

/** Les objets en cours (non retirés) des incidents donnés. Renvoie { objets, erreur }. */
export async function chargerObjetsCarte(supabase, contexteId, incidentIds) {
  if (!contexteId || !incidentIds?.length) return { objets: [], erreur: null }
  const { data, error } = await supabase
    .from('objets_carte')
    .select('id, contexte_id, incident_id, nature, calque, libelle, description, symbole, geometrie, longueur_m, surface_m2, maj_le')
    .eq('contexte_id', contexteId)
    .in('incident_id', incidentIds)
    .is('retire_le', null)
    .order('cree_le')
  if (error) {
    // Migration pas encore appliquée : la carte reste utilisable, sans dessins.
    const absente = /objets_carte|schema cache/.test(error.message ?? '')
    return { objets: [], erreur: absente ? null : error.message }
  }
  return { objets: (data ?? []).map(lireObjet), erreur: null }
}
