-- Tests des objets dessinés sur la carte (migration 20261218170000_objets_carte.sql), à exécuter dans le SQL Editor
-- après la migration (ou, en répétition, à la suite de son texte dans la même requête). Annulés par l'exception
-- finale, qui affiche les résultats. S'appuie sur la Commune Test et son incident en cours.

create temp table t_rep (n serial, etape text, resultat text);
create temp table t_ids as
select c.id as commune,
  (select au.user_id from acces_utilisateurs au where au.contexte_id = c.id and au.niveau_acces = 'ecriture' order by au.user_id limit 1) as membre,
  gen_random_uuid() as etranger,
  (select i.id from incidents i where i.contexte_id = c.id and i.statut = 'en_cours' order by i.date_debut desc limit 1) as incident,
  (select i.id from incidents i where i.contexte_id <> c.id order by i.date_debut desc limit 1) as incident_ailleurs
from contextes c where c.nom = 'Commune Test' limit 1;

create function pg_temp.essai(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    execute p_sql into v;
    v := 'OK ' || coalesce(v, 'null');
  exception when others then
    v := 'REFUS ' || sqlstate || ' : ' || sqlerrm;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

-- Formes autour de (50.3934, 5.5382). Une ligne d'environ 200 m, un carré d'environ 200 m de côté.
create temp table t_formes as select
  '{"type":"Point","coordinates":[5.5382,50.3934]}'::jsonb as point,
  '{"type":"LineString","coordinates":[[5.5368,50.3934],[5.5396,50.3934]]}'::jsonb as ligne,
  '{"type":"LineString","coordinates":[[5.5368,50.3934]]}'::jsonb as ligne_courte,
  '{"type":"Polygon","coordinates":[[[5.5368,50.3925],[5.5396,50.3925],[5.5396,50.3943],[5.5368,50.3943],[5.5368,50.3925]]]}'::jsonb as carre,
  '{"type":"Polygon","coordinates":[[[5.5368,50.3925],[5.5396,50.3943],[5.5396,50.3925],[5.5368,50.3943],[5.5368,50.3925]]]}'::jsonb as papillon;

insert into t_rep (etape, resultat) select 'OC-00 fixtures commune/membre/incident/incident ailleurs',
  format('%s / %s / %s / %s', commune is not null, membre is not null, incident is not null, incident_ailleurs is not null) from t_ids;

-- 1 à 3. Le membre d'écriture dessine un point, une ligne, une zone ; longueur et surface calculées.
insert into t_rep (etape, resultat) select 'OC-01 membre : point (PMA)',
  pg_temp.essai(membre, format($q$with o as (insert into objets_carte (contexte_id, incident_id, nature, calque, libelle, symbole, geometrie)
    values (%L, %L, 'point', 'secours', '  PMA test-oc  ', 'infra_pma', %L) returning libelle, longueur_m, surface_m2, cree_par = auth.uid())
    select libelle || ' / ' || coalesce(longueur_m::text, 'null') || ' / ' || coalesce(surface_m2::text, 'null') || ' / auteur ' || ok from o(libelle, longueur_m, surface_m2, ok)$q$,
    commune, incident, (select point from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-02 membre : ligne (barrage), longueur ~200 m',
  pg_temp.essai(membre, format($q$with o as (insert into objets_carte (contexte_id, incident_id, nature, calque, libelle, geometrie)
    values (%L, %L, 'ligne', 'circulation', 'Barrage test-oc', %L) returning longueur_m) select longueur_m::text from o$q$,
    commune, incident, (select ligne from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-03 membre : zone (périmètre), surface ~40 000 m²',
  pg_temp.essai(membre, format($q$with o as (insert into objets_carte (contexte_id, incident_id, nature, calque, libelle, geometrie)
    values (%L, %L, 'zone', 'perimetres', 'Périmètre test-oc', %L) returning surface_m2, longueur_m) select surface_m2 || ' m² / périmètre ' || longueur_m || ' m' from o$q$,
    commune, incident, (select carre from t_formes)))
  from t_ids;

-- 4. Id posé par l'appareil (file hors ligne) : le renvoi ne crée pas de doublon.
insert into t_rep (etape, resultat) select 'OC-04 renvoi du même id ignoré (file hors ligne)',
  pg_temp.essai(membre, format($q$with a as (insert into objets_carte (id, contexte_id, incident_id, nature, libelle, geometrie)
    values ('00000000-0000-4000-8000-0000000000c1', %L, %L, 'point', 'Hors ligne test-oc', %L) on conflict (id) do nothing returning 1)
    select count(*)::text from a$q$, commune, incident, (select point from t_formes)))
  || ' puis ' ||
  pg_temp.essai(membre, format($q$with a as (insert into objets_carte (id, contexte_id, incident_id, nature, libelle, geometrie)
    values ('00000000-0000-4000-8000-0000000000c1', %L, %L, 'point', 'Hors ligne test-oc', %L) on conflict (id) do nothing returning 1)
    select count(*)::text from a$q$, commune, incident, (select point from t_formes)))
  from t_ids;

-- 5. On glisse un coin de la zone : la surface est recalculée.
insert into t_rep (etape, resultat) select 'OC-05 coin glissé : surface recalculée',
  pg_temp.essai(membre, format($q$with o as (update objets_carte set geometrie = %L where libelle = 'Périmètre test-oc' returning surface_m2) select surface_m2::text from o$q$,
    (select jsonb_set(carre, '{coordinates,0,2}', '[5.5410,50.3950]'::jsonb) from t_formes)))
  from t_ids;

-- 6 à 9. Formes refusées.
insert into t_rep (etape, resultat) select 'OC-06 zone en nœud papillon refusée',
  pg_temp.essai(membre, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'zone', 'x', %L) returning 'inséré'$q$,
    commune, incident, (select papillon from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-07 ligne d''un seul point refusée',
  pg_temp.essai(membre, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'ligne', 'x', %L) returning 'inséré'$q$,
    commune, incident, (select ligne_courte from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-08 nature ligne avec un Polygon refusée',
  pg_temp.essai(membre, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'ligne', 'x', %L) returning 'inséré'$q$,
    commune, incident, (select carre from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-09 libellé vide refusé',
  pg_temp.essai(membre, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'point', '   ', %L) returning 'inséré'$q$,
    commune, incident, (select point from t_formes)))
  from t_ids;

-- 10 et 11. Rattachement : pas d'incident d'un autre contexte, et l'incident ne change pas.
insert into t_rep (etape, resultat) select 'OC-10 incident d''un autre contexte refusé',
  pg_temp.essai(membre, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'point', 'x', %L) returning 'inséré'$q$,
    commune, incident_ailleurs, (select point from t_formes)))
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-11 nature figée',
  pg_temp.essai(membre, $q$with o as (update objets_carte set nature = 'zone' where libelle = 'Barrage test-oc' returning 1) select count(*)::text from o$q$)
  from t_ids;

-- 12 et 13. Droits : un inconnu du contexte ne voit ni n'écrit rien.
insert into t_rep (etape, resultat) select 'OC-12 étranger : lecture vide',
  pg_temp.essai(etranger, $q$select count(*)::text from objets_carte where libelle like '%test-oc%'$q$)
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-13 étranger : écriture refusée',
  pg_temp.essai(etranger, format($q$insert into objets_carte (contexte_id, incident_id, nature, libelle, geometrie) values (%L, %L, 'point', 'x', %L) returning 'inséré'$q$,
    commune, incident, (select point from t_formes)))
  from t_ids;

-- 14 à 16. Retrait : l'heure et l'auteur sont posés par la base, l'objet ne se modifie plus, et rien ne se supprime.
insert into t_rep (etape, resultat) select 'OC-14 retrait du barrage',
  pg_temp.essai(membre, $q$with o as (update objets_carte set retire_le = '2000-01-01' where libelle = 'Barrage test-oc' returning retire_le > now() - interval '1 minute', retire_par = auth.uid()) select format('heure serveur %s, auteur %s', a, b) from o(a, b)$q$)
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-15 objet retiré non modifiable',
  pg_temp.essai(membre, $q$with o as (update objets_carte set libelle = 'Barrage bis' where libelle = 'Barrage test-oc' returning 1) select count(*)::text from o$q$)
  from t_ids;
insert into t_rep (etape, resultat) select 'OC-16 suppression refusée',
  pg_temp.essai(membre, $q$with o as (delete from objets_carte where libelle like '%test-oc%' returning 1) select count(*)::text from o$q$)
  from t_ids;

-- 17. Colonnes calculées : le client ne force ni la surface ni l'auteur.
insert into t_rep (etape, resultat) select 'OC-17 surface forcée refusée (droit de colonne)',
  pg_temp.essai(membre, $q$with o as (update objets_carte set surface_m2 = 1 where libelle = 'Périmètre test-oc' returning 1) select count(*)::text from o$q$)
  from t_ids;

do $$
declare r text;
begin
  select string_agg(format('%s | %s', etape, resultat), E'\n' order by n) into r from t_rep;
  raise exception E'Résultats (transaction annulée) :\n%', r;
end $$;
