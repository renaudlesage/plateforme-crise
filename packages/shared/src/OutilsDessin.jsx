import { useEffect, useMemo, useRef, useState } from 'react'
import { Marker, Polygon, Polyline, CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { svgSymbole } from './symboles.js'
import { PaletteSymboles } from './Symboles.jsx'
import { nouvelleCle } from './reessai.js'
import { libelleDistance } from './geo.js'
import {
  CALQUES_DESSIN,
  CALQUE_PAR_DEFAUT,
  LIBELLE_CALQUE_DESSIN,
  NATURES_DESSIN,
  couleurCalque,
  centreObjet,
  translater,
  insererSommet,
  retirerSommet,
  deplacerSommet,
  problemeForme,
  mesureObjet,
  longueurM,
  versGeoJson,
  operationCreation,
  operationForme,
  operationProprietes,
  operationRetrait,
  chargerObjetsCarte,
} from './dessins.js'

/**
 * Les objets dessinés des incidents affichés, relus toutes les 30 s (dessins des autres postes).
 * Migration pas encore appliquée : liste vide, la carte reste utilisable.
 */
export function useObjetsCarte(supabase, contexteId, incidentIds, intervalleMs = 30000) {
  const [etat, setEtat] = useState({ objets: [], erreur: null })
  const cle = [...(incidentIds ?? [])].sort().join(',')
  useEffect(() => {
    if (!contexteId || !cle) {
      setEtat({ objets: [], erreur: null })
      return undefined
    }
    let annule = false
    const lire = async () => {
      try {
        const r = await chargerObjetsCarte(supabase, contexteId, cle.split(','))
        if (!annule) setEtat(r)
      } catch {
        /* hors réseau : on garde ce qu'on a */
      }
    }
    lire()
    const t = setInterval(lire, intervalleMs)
    return () => {
      annule = true
      clearInterval(t)
    }
  }, [supabase, contexteId, cle, intervalleMs])
  return etat
}

/**
 * Outils de dessin de la carte tactique (18/12/2026), repris de l'Implantation d'Eventware.
 *
 * À placer DANS une CarteCrise (enfant) : la barre d'outils et le panneau sont dans la carte, donc restent
 * là en plein écran. Une barre d'outils explicite, comme dans un logiciel de dessin, un seul outil à la fois :
 *   flèche — sélectionner un objet ; sélectionné, il se glisse (souris), ses coins se glissent (souris et doigt),
 *            un rond au milieu d'un côté ajoute un coin, un double-clic sur un coin le retire ;
 *            au doigt, « Déplacer » puis un toucher déplace tout l'objet ;
 *   main   — ne fait que déplacer la carte : au doigt, on n'attrape plus un objet en voulant faire défiler ;
 *   règle  — touche des points, la distance cumulée s'affiche (rien n'est enregistré) ;
 *   point, ligne, zone — dessiner un objet, puis lui donner un nom, un calque (et un symbole pour un point).
 * Les calques ne sont qu'un filtre d'affichage, mémorisé sur l'appareil : un calque masqué ne se sélectionne pas.
 *
 * Le composant ne connaît pas Supabase : il reçoit les objets (`chargerObjetsCarte`) et `ecrire(operation)`,
 * comme les formulaires d'EditionCarte (écriture directe au CC, file hors ligne au Terrain). Ce qui vient d'être
 * écrit s'affiche aussitôt, même mis en file.
 *
 * @param {Array} objets - objets lus par chargerObjetsCarte (avec `sommets`)
 * @param {(op) => Promise<{statut: 'ok'|'enfile'|'refus', message?: string}>} ecrire
 * @param {string} contexteId
 * @param {string|null} incidentId - incident auquel rattacher un nouvel objet ; null : dessin impossible
 * @param {boolean} [peutModifier]
 * @param {(res, message) => void} [onEcrit] - après chaque écriture acceptée (rechargement, message de la page)
 */
export default function OutilsDessin({ objets = [], ecrire, contexteId, incidentId, peutModifier = true, onEcrit }) {
  const carte = useMap()
  const [outil, setOutil] = useState('fleche')
  const [local, setLocal] = useState({}) // id → objet écrit ici, affiché avant le rechargement
  const [selectionId, setSelectionId] = useState(null)
  const [sommetActif, setSommetActif] = useState(null)
  const [apercu, setApercu] = useState(null) // { id, sommets } pendant un glisser
  const [enCours, setEnCours] = useState([]) // sommets du tracé en cours (ligne, zone, règle)
  const [fiche, setFiche] = useState(null) // { nature, sommets, existant? } : nom, calque, symbole
  const [deplacer, setDeplacer] = useState(false)
  const [message, setMessage] = useState(null) // { texte, erreur }
  const [calquesOuverts, setCalquesOuverts] = useState(false)
  const [masques, setMasques] = useState(lireMasques)
  // Sur une carte étroite (téléphone), les outils n'affichent que leur signe : sinon la barre couvre la carte.
  const [compacte, setCompacte] = useState(() => carte.getSize().x < 640)
  useEffect(() => {
    const suivre = () => setCompacte(carte.getSize().x < 640)
    carte.on('resize', suivre)
    return () => carte.off('resize', suivre)
  }, [carte])

  // Quand la page recharge, ce qui est confirmé en base reprend la main ; ce qui attend le réseau reste.
  useEffect(() => {
    setLocal((l) => Object.fromEntries(Object.entries(l).filter(([, o]) => o.enAttente)))
  }, [objets])

  const tous = useMemo(() => {
    const parId = new Map(objets.map((o) => [o.id, o]))
    for (const [id, o] of Object.entries(local)) parId.set(id, o)
    return [...parId.values()].filter((o) => !o.retire && o.sommets?.length)
  }, [objets, local])
  const visibles = tous.filter((o) => !masques.includes(o.calque))
  const selection = visibles.find((o) => o.id === selectionId) ?? null

  // Changer d'outil abandonne le geste en cours.
  function choisirOutil(o) {
    setOutil(o)
    setEnCours([])
    setDeplacer(false)
    setSommetActif(null)
    if (o !== 'fleche') setSelectionId(null)
    if (!fiche?.existant) setFiche(null)
    setMessage(null)
  }

  async function envoyer(operation, objetLocal, texte) {
    const res = await ecrire(operation)
    if (res.statut === 'refus') {
      setMessage({ texte: res.message ?? 'Écriture refusée.', erreur: true })
      return false
    }
    setLocal((l) => ({ ...l, [objetLocal.id]: { ...objetLocal, enAttente: res.statut === 'enfile' } }))
    setMessage({ texte: res.statut === 'enfile' ? `${texte} — enregistré sur l’appareil, envoi au retour du réseau.` : texte, erreur: false })
    onEcrit?.(res, texte)
    return true
  }

  async function ecrireForme(o, sommets) {
    const probleme = problemeForme(o.nature, sommets)
    if (probleme) {
      setMessage({ texte: probleme, erreur: true })
      setApercu(null)
      return
    }
    await envoyer(operationForme(o, sommets), { ...o, sommets, geometrie: versGeoJson(o.nature, sommets) }, `${o.libelle} déplacé`)
    setApercu(null)
  }

  async function enregistrerFiche(valeurs) {
    if (fiche.existant) {
      const o = fiche.existant
      const ok = await envoyer(operationProprietes(o, valeurs), { ...o, ...valeurs }, `${valeurs.libelle} modifié`)
      if (ok) setFiche(null)
      return
    }
    const id = nouvelleCle()
    const op = operationCreation({ id, contexteId, incidentId, nature: fiche.nature, sommets: fiche.sommets, ...valeurs })
    const ok = await envoyer(op, { ...op.champs, sommets: fiche.sommets }, `${NATURES_DESSIN[fiche.nature].libelle} « ${valeurs.libelle} » ajouté`)
    if (ok) {
      setFiche(null)
      setEnCours([])
      setOutil('fleche')
      setSelectionId(id)
    }
  }

  async function retirer(o) {
    if (!window.confirm(`Retirer « ${o.libelle} » de la carte ? Il reste dans l’historique de l’incident.`)) return
    const ok = await envoyer(operationRetrait(o), { ...o, retire: true }, `${o.libelle} retiré`)
    if (ok) setSelectionId(null)
  }

  function terminerTrace() {
    const nature = outil
    const probleme = problemeForme(nature, enCours)
    if (probleme) {
      setMessage({ texte: probleme, erreur: true })
      return
    }
    setFiche({ nature, sommets: enCours })
  }

  const dessin = outil === 'point' || outil === 'ligne' || outil === 'zone'
  const traceEnCours = outil === 'ligne' || outil === 'zone' || outil === 'regle'

  useMapEvents({
    click(e) {
      const p = [e.latlng.lat, e.latlng.lng]
      if (outil === 'fleche') {
        if (deplacer && selection) {
          // Au doigt : l'objet entier vient se centrer sur le point touché.
          const c = centreObjet(selection.nature, selection.sommets)
          setDeplacer(false)
          ecrireForme(selection, translater(selection.sommets, p[0] - c[0], p[1] - c[1]))
          return
        }
        setSelectionId(null)
        setSommetActif(null)
        return
      }
      if (fiche) return
      if (outil === 'point') {
        setFiche({ nature: 'point', sommets: [p] })
        return
      }
      if (traceEnCours) {
        setEnCours((s) => (s.length >= NATURES_DESSIN.ligne.maximum ? s : [...s, p]))
      }
    },
    dblclick(e) {
      if ((outil === 'ligne' || outil === 'zone') && !fiche) {
        L.DomEvent.stop(e)
        terminerTrace()
      }
    },
  })

  // Pendant un tracé, le double-clic termine : il ne zoome plus. Curseur selon l'outil.
  useEffect(() => {
    if (outil === 'ligne' || outil === 'zone') carte.doubleClickZoom.disable()
    else carte.doubleClickZoom.enable()
    carte.getContainer().style.cursor = dessin || outil === 'regle' || deplacer ? 'crosshair' : outil === 'main' ? 'grab' : ''
    return () => {
      carte.doubleClickZoom.enable()
      carte.getContainer().style.cursor = ''
    }
  }, [carte, outil, dessin, deplacer])

  const interactif = outil === 'fleche'

  return (
    <>
      {visibles.map((o) => (
        <ObjetDessine
          key={`${o.id}-${interactif ? 'i' : 'f'}`}
          o={o}
          sommets={apercu?.id === o.id ? apercu.sommets : o.sommets}
          interactif={interactif}
          selectionne={o.id === selectionId}
          modifiable={interactif && peutModifier && o.id === selectionId}
          sommetActif={o.id === selectionId ? sommetActif : null}
          onSelection={() => {
            setSelectionId(o.id)
            setSommetActif(null)
            setDeplacer(false)
            setMessage(null)
          }}
          onApercu={(s) => setApercu({ id: o.id, sommets: s })}
          onForme={(s) => ecrireForme(o, s)}
          onSommet={setSommetActif}
        />
      ))}

      {traceEnCours && enCours.length > 0 && (
        <>
          {outil === 'zone' && enCours.length > 2 ? (
            <Polygon positions={enCours} interactive={false} pathOptions={{ color: couleurCalque(CALQUE_PAR_DEFAUT.zone), weight: 2, dashArray: '6 6', fillOpacity: 0.1 }} />
          ) : (
            <Polyline
              positions={enCours}
              interactive={false}
              pathOptions={{ color: outil === 'regle' ? '#111827' : couleurCalque(CALQUE_PAR_DEFAUT[outil]), weight: 3, dashArray: '6 6' }}
            />
          )}
          {enCours.map((p, i) => (
            <CircleMarker key={i} center={p} radius={i === 0 ? 6 : 4} interactive={false} pathOptions={{ color: '#111827', fillColor: i === 0 ? '#ffffff' : '#111827', fillOpacity: 1, weight: 2 }} />
          ))}
        </>
      )}
      {fiche && !fiche.existant && fiche.nature === 'point' && (
        <CircleMarker center={fiche.sommets[0]} radius={9} interactive={false} pathOptions={{ color: '#111827', fillColor: couleurCalque(CALQUE_PAR_DEFAUT.point), fillOpacity: 0.8, weight: 3 }} />
      )}

      <Superposition position="haut">
        <BarreOutils outil={outil} onOutil={choisirOutil} dessinPossible={!!incidentId && peutModifier} compacte={compacte} />
        <button type="button" className="discret" style={styleBoutonCarte(calquesOuverts)} onClick={() => setCalquesOuverts((v) => !v)} aria-expanded={calquesOuverts}>
          Calques{masques.length ? ` (${CALQUES_DESSIN.length - masques.length}/${CALQUES_DESSIN.length})` : ''}
        </button>
        {calquesOuverts && (
          <FiltreCalques
            masques={masques}
            nombres={Object.fromEntries(CALQUES_DESSIN.map((c) => [c.cle, tous.filter((o) => o.calque === c.cle).length]))}
            onChange={(m) => {
              setMasques(m)
              ecrireMasques(m)
              if (selection && m.includes(selection.calque)) setSelectionId(null)
            }}
          />
        )}
      </Superposition>

      <Superposition position="bas">
        {message && (
          <p style={{ margin: 0, fontSize: 13, color: message.erreur ? 'var(--etat-chaud)' : 'var(--etat-ok)' }} role={message.erreur ? 'alert' : 'status'}>
            {message.texte}
          </p>
        )}
        {compacte && outil !== 'fleche' && !fiche && (
          <strong style={{ fontSize: 13, color: 'var(--encre)', width: '100%' }}>{OUTILS.find((x) => x.cle === outil)?.aide}</strong>
        )}
        {dessin && !incidentId && <p style={styleConsigne}>Choisis d’abord l’incident auquel rattacher le dessin.</p>}

        {fiche ? (
          <FicheObjet
            key={fiche.existant?.id ?? 'nouveau'}
            nature={fiche.nature}
            existant={fiche.existant}
            mesure={mesureObjet(fiche.nature, fiche.sommets)}
            onAnnuler={() => setFiche(null)}
            onEnregistrer={enregistrerFiche}
          />
        ) : outil === 'regle' ? (
          <div style={styleLigne}>
            <span style={styleConsigne}>
              {enCours.length < 2 ? 'Touche deux points ou plus pour mesurer.' : `Distance : ${libelleDistance(longueurM(enCours))} (${enCours.length} points)`}
            </span>
            {enCours.length > 0 && (
              <button type="button" className="discret" onClick={() => setEnCours([])}>Effacer</button>
            )}
          </div>
        ) : (outil === 'ligne' || outil === 'zone') && incidentId ? (
          <div style={styleLigne}>
            <span style={styleConsigne}>
              {enCours.length === 0
                ? outil === 'ligne' ? 'Touche la carte point après point (barrage, déviation…).' : 'Touche les coins dans l’ordre du tour.'
                : `${enCours.length} ${outil === 'zone' ? 'coin' : 'point'}${enCours.length > 1 ? 's' : ''}${enCours.length > 1 ? ` · ${mesureObjet(outil === 'zone' && enCours.length > 2 ? 'zone' : 'ligne', enCours)}` : ''}`}
            </span>
            {enCours.length > 0 && (
              <>
                <button type="button" className="discret" onClick={() => setEnCours((s) => s.slice(0, -1))}>Retirer le dernier</button>
                <button type="button" className="principal" onClick={terminerTrace}>Terminer</button>
              </>
            )}
          </div>
        ) : outil === 'point' && incidentId ? (
          <span style={styleConsigne}>Touche la carte à l’endroit du point.</span>
        ) : selection ? (
          <div style={styleLigne}>
            <span style={{ fontSize: 13, color: 'var(--encre)' }}>
              <strong>{selection.libelle}</strong> · {LIBELLE_CALQUE_DESSIN[selection.calque] ?? selection.calque}
              {selection.nature !== 'point' && ` · ${mesureObjet(selection.nature, selection.sommets)}`}
              {selection.enAttente && ' · en attente du réseau'}
              {selection.description && <span style={{ display: 'block', color: 'var(--sourdine)' }}>{selection.description}</span>}
              {deplacer && <span style={{ display: 'block', color: 'var(--etat-info)' }}>Touche la carte là où l’objet doit aller.</span>}
            </span>
            {peutModifier && (
              <>
                <button type="button" className="discret" onClick={() => setFiche({ nature: selection.nature, sommets: selection.sommets, existant: selection })}>Modifier</button>
                <button type="button" className="discret" aria-pressed={deplacer} onClick={() => setDeplacer((d) => !d)}>{deplacer ? 'Annuler le déplacement' : 'Déplacer'}</button>
                {sommetActif != null && selection.nature !== 'point' && (
                  <button
                    type="button"
                    className="discret"
                    onClick={() => {
                      const s = retirerSommet(selection.nature, selection.sommets, sommetActif)
                      if (!s) {
                        setMessage({ texte: selection.nature === 'zone' ? 'Une zone garde au moins trois coins.' : 'Une ligne garde au moins deux points.', erreur: true })
                        return
                      }
                      setSommetActif(null)
                      ecrireForme(selection, s)
                    }}
                  >
                    Retirer ce coin
                  </button>
                )}
                <button type="button" className="discret" onClick={() => retirer(selection)}>Retirer de la carte</button>
              </>
            )}
            <button type="button" className="discret" onClick={() => setSelectionId(null)}>Fermer</button>
          </div>
        ) : null}
      </Superposition>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Un objet sur la carte                                               */

function ObjetDessine({ o, sommets, interactif, selectionne, modifiable, sommetActif, onSelection, onApercu, onForme, onSommet }) {
  const carte = useMap()
  const glisse = useRef(false)
  const couleur = couleurCalque(o.calque)
  const trait = selectionne ? '#111827' : couleur

  // Glisser tout l'objet à la souris (Eventware) : la carte ne bouge pas pendant le geste, on écrit à la dépose.
  function debut(e) {
    if (!modifiable) return
    const ev = e.originalEvent
    if (ev?.button != null && ev.button !== 0) return
    if (ev?.pointerType === 'touch' || ev?.touches) return // au doigt : « Déplacer » puis un toucher
    carte.dragging.disable()
    const origine = e.latlng
    const depart = sommets
    glisse.current = true
    const vers = (m) => translater(depart, m.latlng.lat - origine.lat, m.latlng.lng - origine.lng)
    const bouge = (m) => glisse.current && onApercu(vers(m))
    const fin = (m) => {
      carte.off('mousemove', bouge)
      carte.off('mouseup', fin)
      carte.dragging.enable()
      if (!glisse.current) return
      glisse.current = false
      if (Math.abs(m.latlng.lat - origine.lat) > 1e-7 || Math.abs(m.latlng.lng - origine.lng) > 1e-7) onForme(vers(m))
    }
    carte.on('mousemove', bouge)
    carte.on('mouseup', fin)
  }

  const evenements = interactif
    ? {
        click(e) {
          // Sinon le clic remonte à la carte, qui désélectionne aussitôt.
          L.DomEvent.stopPropagation(e)
          onSelection()
        },
        mousedown: debut,
      }
    : {}
  // react-leaflet ne réapplique pas `permanent` : la clé recrée l'étiquette avec la sélection.
  const etiquette = (
    <Tooltip key={selectionne ? 'fixe' : 'survol'} direction={o.nature === 'point' ? 'top' : 'center'} permanent={selectionne} offset={o.nature === 'point' ? [0, -16] : [0, 0]}>
      {o.libelle}
    </Tooltip>
  )

  if (o.nature === 'point') {
    const html = o.symbole
      ? svgSymbole(o.symbole, { taille: selectionne ? 40 : 34, badge: couleur })
      : null
    const taille = selectionne ? 40 : 34
    const icone = L.divIcon({
      className: '',
      html:
        html ??
        `<div style="width:${taille / 2}px;height:${taille / 2}px;margin:${taille / 4}px;border-radius:50%;background:${couleur};border:3px solid ${selectionne ? '#111827' : '#ffffff'};box-shadow:0 1px 3px rgba(0,0,0,.4)"></div>`,
      iconSize: [taille, taille],
      iconAnchor: [taille / 2, taille / 2],
    })
    return (
      <Marker
        position={sommets[0]}
        icon={icone}
        interactive={interactif}
        draggable={modifiable}
        zIndexOffset={selectionne ? 800 : 0}
        title={o.libelle}
        alt={o.libelle}
        eventHandlers={
          interactif
            ? {
                click(e) {
                  L.DomEvent.stopPropagation(e)
                  onSelection()
                },
                dragend(e) {
                  const p = e.target.getLatLng()
                  onForme([[p.lat, p.lng]])
                },
              }
            : {}
        }
      >
        {etiquette}
      </Marker>
    )
  }

  const forme =
    o.nature === 'zone' ? (
      <Polygon positions={sommets} interactive={interactif} pathOptions={{ color: trait, weight: selectionne ? 3 : 2, fillColor: couleur, fillOpacity: selectionne ? 0.3 : 0.15 }} eventHandlers={evenements}>
        {etiquette}
      </Polygon>
    ) : (
      <Polyline positions={sommets} interactive={interactif} pathOptions={{ color: trait, weight: selectionne ? 6 : 4, opacity: 0.9, lineCap: 'round' }} eventHandlers={evenements}>
        {etiquette}
      </Polyline>
    )

  if (!modifiable) return forme

  // Poignées : un coin se glisse (double-clic : retiré, toucher : choisi pour « Retirer ce coin ») ;
  // le rond au milieu d'un côté ajoute un coin.
  const cotes = o.nature === 'zone' ? sommets.length : sommets.length - 1
  return (
    <>
      {forme}
      {sommets.map((p, i) => (
        <Marker
          key={`s${i}-${sommets.length}`}
          position={p}
          draggable
          zIndexOffset={1000}
          title={`Coin ${i + 1} : glisse-le pour déformer`}
          alt={`Coin ${i + 1}`}
          icon={sommetActif === i ? ICONE_COIN_ACTIF : ICONE_COIN}
          eventHandlers={{
            click(e) {
              L.DomEvent.stopPropagation(e)
              onSommet(i)
            },
            dblclick(e) {
              L.DomEvent.stop(e)
              const s = retirerSommet(o.nature, sommets, i)
              if (s) onForme(s)
            },
            // Pas de changement d'état au début du glisser : changer l'icône recrée le marqueur et coupe le geste.
            drag(e) {
              const q = e.target.getLatLng()
              onApercu(deplacerSommet(sommets, i, [q.lat, q.lng]))
            },
            dragend(e) {
              const q = e.target.getLatLng()
              onSommet(i)
              onForme(deplacerSommet(sommets, i, [q.lat, q.lng]))
            },
          }}
        />
      ))}
      {Array.from({ length: cotes }, (_, i) => {
        const a = sommets[i]
        const b = sommets[(i + 1) % sommets.length]
        return (
          <Marker
            key={`m${i}-${sommets.length}`}
            position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]}
            zIndexOffset={900}
            title="Ajouter un coin ici"
            alt="Ajouter un coin"
            icon={L.divIcon({ className: '', html: poignee(12, couleur, '#ffffff'), iconSize: [12, 12], iconAnchor: [6, 6] })}
            eventHandlers={{
              click(e) {
                L.DomEvent.stopPropagation(e)
                onSommet(i + 1)
                onForme(insererSommet(sommets, i))
              },
            }}
          />
        )
      })}
    </>
  )
}

function poignee(taille, fond, bord) {
  return `<div style="width:${taille}px;height:${taille}px;border-radius:50%;background:${fond};border:2px solid ${bord};box-shadow:0 1px 3px rgba(0,0,0,.45);box-sizing:border-box"></div>`
}
// Icônes créées une fois : une icône neuve à chaque rendu ferait recréer le marqueur, en plein glisser.
const ICONE_COIN = L.divIcon({ className: '', html: poignee(18, '#ffffff', '#111827'), iconSize: [18, 18], iconAnchor: [9, 9] })
const ICONE_COIN_ACTIF = L.divIcon({ className: '', html: poignee(18, '#111827', '#ffffff'), iconSize: [18, 18], iconAnchor: [9, 9] })

/* ------------------------------------------------------------------ */
/* Barre d'outils, calques, fiche                                      */

const OUTILS = [
  { cle: 'fleche', signe: '➤', libelle: 'Sélectionner', aide: 'Sélectionner et glisser un objet' },
  { cle: 'main', signe: '✋', libelle: 'Déplacer la carte', aide: 'Déplacer la carte sans rien attraper' },
  { cle: 'regle', signe: '📏', libelle: 'Mesurer', aide: 'Mesurer une distance' },
  { cle: 'point', signe: '●', libelle: 'Point', aide: 'Poser un point (PMA, PRV…)', dessin: true },
  { cle: 'ligne', signe: '╱', libelle: 'Ligne', aide: 'Tracer une ligne (barrage, déviation…)', dessin: true },
  { cle: 'zone', signe: '⬠', libelle: 'Zone', aide: 'Tracer une zone (périmètre, secteur…)', dessin: true },
]

function BarreOutils({ outil, onOutil, dessinPossible, compacte }) {
  return (
    <div role="toolbar" aria-label="Outils de dessin" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {OUTILS.map((o) => (
        <button
          key={o.cle}
          type="button"
          className="discret"
          title={o.aide}
          aria-label={o.aide}
          aria-pressed={outil === o.cle}
          disabled={o.dessin && !dessinPossible}
          onClick={() => onOutil(o.cle)}
          style={{ ...styleBoutonCarte(outil === o.cle), ...(compacte ? { minWidth: 44, minHeight: 44, padding: '4px 8px', fontSize: 18 } : {}) }}
        >
          <span aria-hidden="true">{o.signe}</span>
          {!compacte && <span style={{ fontSize: 12 }}> {o.libelle}</span>}
        </button>
      ))}
    </div>
  )
}

function FiltreCalques({ masques, nombres, onChange }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '6px 2px 0' }}>
      {CALQUES_DESSIN.map((c) => (
        <label key={c.cle} title={c.exemple} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--encre)', textTransform: 'none', letterSpacing: 'normal', background: 'var(--surface)', padding: '2px 6px', borderRadius: 4 }}>
          <input
            type="checkbox"
            checked={!masques.includes(c.cle)}
            onChange={() => onChange(masques.includes(c.cle) ? masques.filter((x) => x !== c.cle) : [...masques, c.cle])}
          />
          <span style={{ width: 10, height: 10, borderRadius: 2, background: c.couleur, display: 'inline-block' }} />
          {c.libelle}
          {nombres[c.cle] ? <span style={{ color: 'var(--sourdine)' }}>({nombres[c.cle]})</span> : null}
        </label>
      ))}
    </div>
  )
}

function FicheObjet({ nature, existant, mesure, onAnnuler, onEnregistrer }) {
  const [libelle, setLibelle] = useState(existant?.libelle ?? '')
  const [calque, setCalque] = useState(existant?.calque ?? CALQUE_PAR_DEFAUT[nature])
  const [symbole, setSymbole] = useState(existant?.symbole ?? null)
  const [description, setDescription] = useState(existant?.description ?? '')
  const [envoi, setEnvoi] = useState(false)
  const valide = libelle.trim().length > 0 && libelle.trim().length <= 120

  async function valider(e) {
    e.preventDefault()
    if (!valide || envoi) return
    setEnvoi(true)
    await onEnregistrer({ libelle: libelle.trim(), calque, symbole, description: description.trim() || null })
    setEnvoi(false)
  }

  return (
    <form onSubmit={valider} style={{ display: 'grid', gap: 8, maxHeight: '45vh', overflowY: 'auto' }}>
      <strong style={{ fontSize: 14, color: 'var(--encre)' }}>
        {existant ? `Modifier « ${existant.libelle} »` : `Nouveau : ${NATURES_DESSIN[nature].libelle.toLowerCase()}`}
        {mesure && <span style={{ fontWeight: 400, color: 'var(--sourdine)' }}> · {mesure}</span>}
      </strong>
      <label style={styleChamp}>
        Nom
        <input value={libelle} maxLength={120} autoFocus onChange={(e) => setLibelle(e.target.value)} placeholder={nature === 'ligne' ? 'ex. Barrage rue de la Gare' : nature === 'zone' ? 'ex. Périmètre d’exclusion' : 'ex. PMA'} />
      </label>
      <label style={styleChamp}>
        Calque
        <select value={calque} onChange={(e) => setCalque(e.target.value)}>
          {CALQUES_DESSIN.map((c) => (
            <option key={c.cle} value={c.cle}>{c.libelle} ({c.exemple})</option>
          ))}
        </select>
      </label>
      {nature === 'point' && <PaletteSymboles valeur={symbole} onChange={setSymbole} titre="Symbole" sansDefaut={false} />}
      <label style={styleChamp}>
        Précisions (facultatif)
        <textarea value={description} maxLength={1000} rows={2} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div style={styleLigne}>
        <button type="submit" className="principal" disabled={!valide || envoi}>{envoi ? 'Envoi…' : 'Enregistrer'}</button>
        <button type="button" className="discret" onClick={onAnnuler}>Annuler</button>
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------ */
/* Superpositions dans la carte                                        */

/** Un cadre posé sur la carte : les clics et la molette n'atteignent pas la carte dessous. */
function Superposition({ position, children }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current) return
    L.DomEvent.disableClickPropagation(ref.current)
    L.DomEvent.disableScrollPropagation(ref.current)
  }, [])
  const vide = !children || (Array.isArray(children) && children.every((c) => !c))
  return (
    <div
      ref={ref}
      style={{
        position: 'absolute',
        zIndex: 1000,
        left: 56,
        right: position === 'haut' ? 140 : 10,
        ...(position === 'haut' ? { top: 10 } : { bottom: 'max(10px, env(safe-area-inset-bottom))' }),
        display: vide ? 'none' : 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 6,
        padding: position === 'haut' ? 0 : '8px 10px',
        background: position === 'haut' ? 'transparent' : 'var(--surface)',
        borderRadius: 8,
        boxShadow: position === 'haut' ? 'none' : 'var(--ombre-flottant)',
        pointerEvents: 'auto',
      }}
    >
      {children}
    </div>
  )
}

const styleBoutonCarte = (actif) => ({
  minHeight: 40,
  padding: '6px 10px',
  fontSize: 13,
  background: actif ? 'var(--encre)' : 'var(--surface)',
  color: actif ? 'var(--surface)' : 'var(--encre)',
  border: '1px solid var(--trait-fort)',
  boxShadow: 'var(--ombre-flottant)',
})
const styleLigne = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, width: '100%' }
const styleConsigne = { fontSize: 13, color: 'var(--encre)', flex: '1 1 200px' }
const styleChamp = { display: 'grid', gap: 3, fontSize: 12, color: 'var(--sourdine)' }

const CLE_MASQUES = 'crisiware.calques_dessin_masques'
function lireMasques() {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_MASQUES) ?? '[]')
    return Array.isArray(v) ? v.filter((c) => typeof c === 'string') : []
  } catch {
    return []
  }
}
function ecrireMasques(m) {
  try {
    localStorage.setItem(CLE_MASQUES, JSON.stringify(m))
  } catch {
    /* stockage indisponible : le choix vaut pour cette visite */
  }
}
