import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { MiseAJour } from '@plateforme-crise/shared'
import './index.css'
import 'leaflet/dist/leaflet.css'

// Pas de service worker : la console Plateforme est un outil d'administration
// en ligne, sans usage hors-ligne.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MiseAJour />
    <App />
  </React.StrictMode>
)
