import { useEffect, useState } from 'react'

const CLE_STOCKAGE = 'eventware-theme'

// Même règle dans toutes les applis : Auto (suit l'appareil), Clair, Sombre.
const SUIVANT = { auto: 'clair', clair: 'sombre', sombre: 'auto' }
const LIBELLE = { auto: 'Auto', clair: 'Clair', sombre: 'Sombre' }

function themeInitial() {
  try {
    const stocke = localStorage.getItem(CLE_STOCKAGE)
    if (stocke === 'clair' || stocke === 'sombre') return stocke
  } catch {
    // stockage indisponible (navigation privée...) — on retombe sur le système
  }
  return 'auto' // pas de choix explicite : on suit prefers-color-scheme (géré par tokens.css)
}

/**
 * Bascule Auto / Clair / Sombre. En Clair ou Sombre, pose data-theme sur
 * <html> et retient le choix ; en Auto, retire data-theme et oublie le
 * choix, pour que tokens.css suive prefers-color-scheme (le thème change
 * alors tout seul avec l'appareil, nuit tombante, etc.).
 */
export default function BasculeTheme() {
  const [theme, setTheme] = useState(themeInitial)

  useEffect(() => {
    const racine = document.documentElement
    try {
      if (theme === 'auto') {
        racine.removeAttribute('data-theme')
        localStorage.removeItem(CLE_STOCKAGE)
      } else {
        racine.setAttribute('data-theme', theme)
        localStorage.setItem(CLE_STOCKAGE, theme)
      }
    } catch {
      // stockage indisponible : le choix vaut pour la session
    }
  }, [theme])

  return (
    <button
      type="button"
      onClick={() => setTheme(SUIVANT[theme])}
      className="plaque"
      title={`Affichage : ${LIBELLE[theme]}. Auto suit l’appareil, Clair ou Sombre au choix.`}
    >
      {LIBELLE[theme]}
    </button>
  )
}
