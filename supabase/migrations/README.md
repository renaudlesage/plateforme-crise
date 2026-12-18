# Migrations Supabase

Ce dossier est versionné depuis le 18 octobre 2026. Les migrations antérieures (schéma initial, modules, exercices,
journal des décisions…) ont été appliquées directement sur le projet `apjswshvzbejpvlxfnek` et ne sont pas toutes
reproduites ici : la base de production fait foi. Chaque fichier ci-dessous a été appliqué tel quel.

| Fichier | Objet |
|---|---|
| `20261018120000_journal_decisions_auteurs.sql` | Fonction `journal_decisions_auteurs` (auteur des saisies du journal) |
| `20261018140000_pont_commune_evenements.sql` | Pont commune → événements : tables, droits, propositions automatiques, envoi après validation |
| `20261018160000_situation_capacite.sql` | Capacité `situation` ajoutée aux rôles |
| `20261018160100_situation_societale.sql` | Page CC › Situation : sources, épingles personnelles, vérifications partagées (ajout seul) |
| `20261018160200_situation_referentiel_national.sql` | Chargement des 42 sources nationales de départ |
| `20261019090000_entraide_fondations.sql` | Entraide (bénévoles et moyens privés) : capacité `entraide`, coordinateur par incident, enrichissement de `benevoles_entraide`, `ressources`, `moyens_engages`, `requisitions`, fonctions de commandement |
| `20261019090100_entraide_tables.sql` | Points d'accueil, présences, équipes, missions (historique en ajout seul), paramètres communaux, incidents bénévoles, points de collecte, besoins, consignes publiques |
| `20261019090200_entraide_rpc_publiques.sql` | Accès sans compte par QR (enregistrement, suivi, sortie), déclaration d'un moyen privé, page publique de l'entraide |
| `20261102090000_b03a_alertes_garde_fous.sql` | Briefing 03, A : alertes reçues d'un organisateur « à valider » (`valider_alerte_recue`), notification `alerte_recue`, filet « hors incident » pendant un exercice « dans l'outil » — appliquée le 2026-11-02 |
| `20261102100000_b03c_exercice_trames_pieges.sql` | Briefing 03, C : `exercice_trames` (+ 3 trames de départ), `pieges_commune()`, `generer_exercice_commune()` — appliquée le 2026-11-02 |
| `20261102110000_b03b_dossiers_evenements.sql` | Briefing 03, B : `sources_externes_alertes.objets`, événements proposés par un organisateur, `evenements_territoire_dossiers`, `recevoir_dossier_evenement()`, `decider_evenement_propose()` — appliquée le 2026-11-02 |
| `20261102120000_b03d_exercice_conjoint.sql` | Briefing 03, D : exercice conjoint, invariants E1 à E4 en base, `emission_charge()`, `recevoir_alerte_exercice()`, `clore_exercice` désactive les liens d'exercice — appliquée le 2026-11-02, après b03b |
| `20261019120000_console_plateforme.sql` | Console Plateforme : suspension d'un client (`contextes.suspendu`, prise en compte par `mon_niveau_acces`), journal `journal_plateforme`, fonctions `plateforme_*` réservées au super-admin |
| `20261020130000_risques_territoire.sql` | Risques du territoire : table `risques_territoire` (menace, distincte de l'objet à risque), liens objet ↔ risque (rôle source / enjeu) et risque ↔ fonctions critiques, `risque_id` sur les seuils, plans de référence, plans d'action, évaluations et mesures, repointage de `exercices.fiche_risque_id` et du triage PGUI, fusion de `matrice_risques`, déplacement des fiches STARTER, retrait des huit champs scénario d'`objets_a_risque` |
| `20261020160000_correctifs_securite.sql` | Correctifs de sécurité : droits par colonne et trigger de garde sur `contextes`, inscriptions publiques de bénévoles forcées « en_attente », plus d'insertion directe dans `plans_urgence_menages`, `contextes_publics()` sans plateforme ni clients suspendus, journal des ingestions externes borné, droits inutiles retirés à `anon` et `authenticated` |
| `20261020213000_f5_journal_empreinte.sql` | F5 : références signalement / alerte sur `journal_decisions`, empreinte SHA-256 chaînée calculée à l'insertion, `verifier_journal_decisions()` |
| `20261020213100_f3_planification.sql` | F3 : extensions `pg_cron` et `pg_net`, table `jobs_etat`, `jobs_signaler()`, `jobs_muets()` |
| `20261020213200_f1_communes_be.sql` | F1 : table `communes_be` ; données dans `supabase/seed/communes_be.sql` (565 communes ; zones de secours et de police des communes wallonnes d'après Eventware), généré par `scripts/seed/communes_be.py` |
| `20261021090000_c1_alertes_externes_regles_reveil.sql` | C1 : `alertes_externes` (avertissements météo en ajout seul : flux, saisie manuelle, fixture), vue `alertes_externes_en_cours`, `regles_reveil`, `regles_reveil_correspondantes()` |
| `20261021120000_c1_moteur_reveil.sql` | C1 : moteur de réveil (seuil le plus élevé par fiche, événement en veille, journal, file de notifications), `parametres_reveil`, `reveils`, `notifications` (F2), `alertes_externes_traitements`, `acquitter_reveil()`, tâche `reveil_escalade` chaque minute |
| `20261121120000_zones_contour.sql` | Zones d'intervention à contour libre : colonne `contour` (Polygon GeoJSON), déclencheur de contrôle et de calcul du centre / rayon englobant (contour non modifiable), `zone_intervention_du_point` tenant compte du contour — appliquée le 2026-11-21 (version `20261121191221`) |
| `20261119100000_geo_barriere_franchissements.sql` | Géo-barrière, palier 1 : `franchissements_zone` (entrées/sorties de zone rouge détectées par Terrain, ajout seul, envoyées seulement si la position est partagée), déclencheur de cohérence `franchissements_zone_controle()` |
| `20261218170000_objets_carte.sql` | Objets dessinés sur la carte tactique (point à symbole, ligne, zone) par incident et par calque : forme modifiable, contrôlée et mesurée en base, retrait au lieu de suppression, droits `incidents` — appliquée le 18/12/2026 (outil Supabase, 18 tests verts en répétition) (tests : `supabase/tests/objets_carte.sql`) |

Attention : les fichiers de l'entraide sont l'état final (correctifs appliqués en base sous les noms `entraide_missions_affectation_close`, `entraide_missions_historique_after`, `entraide_equipes_chef_controle`, `entraide_fermeture_horodatee_serveur`, `entraide_code_erreur_pab_ferme`, `entraide_missions_zone_rouge_derogation`, `entraide_missions_reouverture`, y figurent déjà). Le fichier du pont est l'état final (deux correctifs appliqués après coup en base, sous les noms
`pont_commune_evenements_correctif_rehausse` et `pont_commune_evenements_revoke_triggers`, y figurent déjà).

Console Plateforme : le fichier est l'état final. Il a été appliqué en base en plusieurs morceaux
(`console_plateforme_1_suspension`, `_2_journal`, `_3_droits_internes`, `_4_clients`,
`_5_utilisateurs`, `_7_supervision`) ; `plateforme_retirer_acces` et `plateforme_desactiver_utilisateur`
ont été créées à la main dans le SQL Editor le 19 octobre 2026.

Risques du territoire : le fichier a été exécuté tel quel dans le SQL Editor le 20 octobre 2026 (l'outil de
migration n'a pas pu faire afficher sa demande de confirmation des instructions destructrices). Il n'apparaît
donc pas dans l'historique `supabase_migrations.schema_migrations`.

Correctifs de sécurité : répété le 20 octobre 2026 dans des transactions annulées (attaques avant / après,
parcours des apps), approuvé par Ren, puis appliqué tel quel le même jour par l'outil de migration : il figure
dans l'historique sous la version `20261020211056` (nom `correctifs_securite`) et non sous la date du fichier.
Effet vérifié en SQL après application, voir `docs/roadmap/CORRESPONDANCE.md`, section 6.

Fondations F1, F3, F5 : répétées le 20 octobre 2026 dans des transactions annulées (seed réduit à 13 communes
représentatives), approuvées par Ren, puis appliquées telles quelles le même jour par l'outil de migration, dans
l'ordre F5, F3, F1 : versions `20261020214032` (`f5_journal_empreinte`), `20261020214055` (`f3_planification`) et
`20261020214114` (`f1_communes_be`) dans l'historique. Le seed `supabase/seed/communes_be.sql` est une donnée, pas
une migration : chargé ensuite en cinq lots par l'outil SQL (mêmes valeurs, même upsert, donc rejouable), contenu
de la table comparé au fichier par empreinte md5 : identique. Tests : `supabase/tests/fondations_f1_f3_f5.sql`
(transaction annulée, résultats affichés par l'exception finale), rejoués sur la base réelle après application.

C1, avertissements et règles de réveil : répété le 21 octobre 2026 dans une transaction annulée (migration et
tests ensemble, 31 contrôles conformes), approuvé par Ren, puis appliqué tel quel le même jour par l'outil de
migration : version `20261021090450` (`c1_alertes_externes_regles_reveil`). Tests rejoués sur la base réelle :
`supabase/tests/c1_alertes_regles_reveil.sql`, 31 contrôles conformes. Le message CAP reçu est découpé en lignes par
`supabase/functions/_shared/cap.ts` (tests Vitest : `npm test`).

C1, moteur de réveil : répété le 21 octobre 2026 avec la migration précédente dans une transaction annulée
(22 vérifications conformes), approuvé par Ren, puis appliqué tel quel le même jour : version `20261021090610`
(`c1_moteur_reveil`). Tests rejoués sur la base réelle : `supabase/tests/c1_moteur_reveil.sql`, 22 vérifications
conformes. La migration planifie une tâche pg_cron (`reveil_escalade`, chaque
minute) : l'annuler, c'est `select cron.unschedule('reveil_escalade')`.

Briefing 03 (2 novembre 2026) : quatre migrations répétées dans des transactions annulées avec leurs tests
(`supabase/tests/b03*.sql`), puis appliquées le même jour dans l'ordre b03a, b03c, b03b, b03d. Les remplacements de
contrainte (`notifications_motif_check`, `livre_de_bord_source_type_check`) ont été appliqués à part, avant le reste du
fichier : versions `20261102102059` à `20261102102449` (noms `b03a_0_notifications_motif`, `b03a_alertes_garde_fous`,
`b03c_exercice_trames_pieges`, `b03c_exercice_trames_depart`, `b03b_dossiers_evenements`, `b03d_0_livre_de_bord_source_type`,
`b03d_exercice_conjoint`). Le contenu appliqué est celui des fichiers (commentaires de tête exceptés).

C5, immersion des exercices (13 novembre 2026) : `20261113100000_c05a_exercice_immersion.sql`, répétée dans une transaction
annulée avec ses tests (`supabase/tests/c05a_exercice_immersion.sql`), approuvée par Ren et appliquée telle quelle le
13 novembre 2026 : version `20261113182237` (`c05a_exercice_immersion`). Tests rejoués sur la base réelle : conformes.
Elle planifie la tâche pg_cron `exercices_diffusion` (chaque minute) ; l'annuler : `select cron.unschedule('exercices_diffusion')`.

C6, coordination de la cellule (13 novembre 2026) : `20261113110000_c06a_coordination_cellule.sql` (après C5), répétée dans
des transactions annulées avec ses tests (`supabase/tests/c06a_coordination_cellule.sql`), approuvée par Ren le 13 novembre
2026. À l'application, tout le fichier sauf `membres_cellule` était déjà en base, sans trace dans l'historique (exécuté hors de
l'outil de migration) ; vérifié identique au fichier. Seule `membres_cellule` a été appliquée : version `20261113182448`
(`c06a_coordination_cellule_complement`). Tests rejoués sur la base réelle : conformes. Aucune tâche planifiée.

C1, ingestion MeteoAlarm et règles par défaut (13 novembre 2026) : `20261113120000_c1_ingestion_meteoalarm.sql`, répétée dans
une transaction annulée avec ses tests (`supabase/tests/c1_ingestion_meteoalarm.sql`), approuvée par Ren et appliquée telle quelle le
13 novembre 2026, après le déploiement de l'Edge Function `ingest-meteoalarm` (sans JWT) ; premier passage réel vérifié. Elle planifie la tâche pg_cron `ingest_meteoalarm`
(toutes les 10 minutes) ; l'annuler : `select cron.unschedule('ingest_meteoalarm')`.

Géo-barrière, palier 1 (19 novembre 2026) : `20261119100000_geo_barriere_franchissements.sql`, répétée dans une transaction
annulée avec ses tests (`supabase/tests/geo_barriere_franchissements.sql`, 19 vérifications conformes), puis appliquée telle
quelle le 19 novembre 2026 (version `geo_barriere_franchissements`). Tests rejoués sur la base réelle : conformes. Aucune tâche
planifiée. Les conseillers de sécurité Supabase ne signalent rien de nouveau (seul `spatial_ref_sys` reste, hors de notre main).
