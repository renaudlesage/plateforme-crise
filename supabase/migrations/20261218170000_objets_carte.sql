-- Objets dessinés sur la carte tactique (étape 1 de la reprise de l'Implantation d'Eventware, 18/12/2026).
--
-- Jusqu'ici, la carte du CC et celle du Terrain posaient des points terrain et des moyens engagés (un point
-- chacun) et des zones d'intervention (cercle ou contour, non modifiable). On ajoute des objets dessinés librement,
-- rattachés à un incident, qu'on corrige en les glissant :
--  - un point avec un symbole de la charte (PMA, PRV, point de rassemblement…) ;
--  - une ligne (barrage, déviation, itinéraire d'évacuation, ligne de front…) ;
--  - une zone (périmètre, secteur, zone de recherche…).
-- Chaque objet porte un calque (filtre d'affichage, une couleur chacun) et un libellé.
--
-- Ce ne sont PAS des zones d'intervention : la géo-barrière, l'entraide et les franchissements ne les voient pas.
-- Un périmètre de sécurité qui doit déclencher l'alerte d'entrée reste une zone d'intervention.
--
-- La forme se modifie (glisser un objet ou un coin) : c'est tout l'intérêt. Pas de suppression pour les rôles
-- applicatifs : on retire un objet (`retire_le`), il reste en base pour le REX, et un objet retiré ne se modifie
-- plus. Écritures directes au CC, par la file hors ligne sur le Terrain (id posé par l'appareil, rejouable).
--
-- Garde-fous en base : incident du même contexte, contexte / incident / nature figés, GeoJSON conforme à la nature
-- (point ; ligne de 2 à 200 points ; zone d'un anneau, 3 à 200 coins, sans croisement), coordonnées plausibles,
-- 100 km de long et 500 km² au plus. La longueur et la surface sont calculées ici.
-- Aucune donnée existante n'est modifiée. Aucun DROP. Rejouable.

create table if not exists public.objets_carte (
  id uuid primary key default gen_random_uuid(),
  contexte_id uuid not null references public.contextes(id) on delete cascade,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  nature text not null check (nature in ('point', 'ligne', 'zone')),
  calque text not null default 'annotations'
    check (calque in ('perimetres', 'circulation', 'secours', 'population', 'logistique', 'dangers', 'annotations')),
  libelle text not null check (char_length(btrim(libelle)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  symbole text check (symbole is null or char_length(symbole) <= 60),
  geometrie jsonb not null check (jsonb_typeof(geometrie) = 'object'),
  longueur_m double precision,
  surface_m2 double precision,
  cree_par uuid default auth.uid() references auth.users(id) on delete set null,
  cree_le timestamptz not null default now(),
  maj_par uuid references auth.users(id) on delete set null,
  maj_le timestamptz not null default now(),
  retire_le timestamptz,
  retire_par uuid references auth.users(id) on delete set null
);

comment on table public.objets_carte is
  'Objets dessinés sur la carte tactique (point à symbole, ligne, zone), rattachés à un incident, rangés par calque. Forme modifiable ; retrait au lieu de suppression. Distincts des zones d''intervention (pas de géo-barrière).';
comment on column public.objets_carte.geometrie is
  'GeoJSON en [lon, lat] : Point (nature point), LineString (ligne, 2 à 200 points), Polygon (zone, un anneau fermé, 3 à 200 coins).';
comment on column public.objets_carte.calque is
  'Calque d''affichage : perimetres, circulation, secours, population, logistique, dangers, annotations.';

create index if not exists objets_carte_incident_idx on public.objets_carte (incident_id) where retire_le is null;
create index if not exists objets_carte_contexte_idx on public.objets_carte (contexte_id) where retire_le is null;

create or replace function public.objets_carte_controle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_geom geometry;
  v_n integer;
  v_longueur double precision;
  v_surface double precision;
  v_type text;
begin
  if tg_op = 'UPDATE' then
    if old.retire_le is not null then
      raise exception 'Cet objet a été retiré de la carte : il ne se modifie plus.' using errcode = 'P0031';
    end if;
    if new.contexte_id is distinct from old.contexte_id or new.incident_id is distinct from old.incident_id
       or new.nature is distinct from old.nature then
      raise exception 'Le contexte, l''incident et la nature d''un objet ne changent pas : retirez-le et dessinez-en un autre.' using errcode = 'P0032';
    end if;
    new.id := old.id;
    new.cree_par := old.cree_par;
    new.cree_le := old.cree_le;
    if new.retire_le is not null then
      new.retire_le := clock_timestamp();
      new.retire_par := auth.uid();
    end if;
  else
    if not exists (select 1 from public.incidents i where i.id = new.incident_id and i.contexte_id = new.contexte_id) then
      raise exception 'Incident inconnu dans ce contexte.' using errcode = 'P0033';
    end if;
    if auth.uid() is not null then
      new.cree_par := auth.uid();
    end if;
    new.cree_le := clock_timestamp();
    new.retire_le := null;
    new.retire_par := null;
  end if;
  new.maj_par := auth.uid();
  new.maj_le := clock_timestamp();
  new.libelle := btrim(new.libelle);

  -- La forme n'est recontrôlée que si elle change (un retrait ou un libellé ne la relit pas).
  if tg_op = 'UPDATE' and new.geometrie is not distinct from old.geometrie then
    new.longueur_m := old.longueur_m;
    new.surface_m2 := old.surface_m2;
    return new;
  end if;

  -- Type GeoJSON attendu, calculé à part : un « case … then » dans la condition d'un « if … then » trompe PL/pgSQL.
  v_type := case new.nature when 'point' then 'Point' when 'ligne' then 'LineString' else 'Polygon' end;
  if new.geometrie->>'type' is distinct from v_type then
    raise exception 'Forme invalide : un % GeoJSON est attendu pour un objet de nature %.', v_type, new.nature
      using errcode = 'P0034';
  end if;
  begin
    v_geom := st_setsrid(st_geomfromgeojson(new.geometrie::text), 4326);
  exception when others then
    raise exception 'Forme illisible.' using errcode = 'P0034';
  end;
  if st_xmin(v_geom) < -180 or st_xmax(v_geom) > 180 or st_ymin(v_geom) < -90 or st_ymax(v_geom) > 90 then
    raise exception 'Forme invalide : coordonnées hors limites.' using errcode = 'P0034';
  end if;

  v_n := st_npoints(v_geom);
  if new.nature = 'ligne' then
    if v_n < 2 or v_n > 200 then
      raise exception 'Ligne invalide : 2 à 200 points.' using errcode = 'P0035';
    end if;
    v_longueur := st_length(v_geom::geography);
    if v_longueur < 1 or v_longueur > 100000 then
      raise exception 'Ligne invalide : longueur hors limites (1 m à 100 km).' using errcode = 'P0035';
    end if;
    new.longueur_m := round(v_longueur::numeric, 1);
    new.surface_m2 := null;
  elsif new.nature = 'zone' then
    if st_nrings(v_geom) <> 1 then
      raise exception 'Zone invalide : un seul contour, sans trou.' using errcode = 'P0036';
    end if;
    if v_n < 4 or v_n > 201 then -- anneau fermé : coins + 1
      raise exception 'Zone invalide : 3 à 200 coins.' using errcode = 'P0036';
    end if;
    if not st_isvalid(v_geom) then
      raise exception 'Zone invalide : le contour se croise. Déplacez un coin pour le défaire.' using errcode = 'P0036';
    end if;
    v_surface := st_area(v_geom::geography);
    if v_surface < 1 or v_surface > 500000000 then
      raise exception 'Zone invalide : surface hors limites (1 m² à 500 km²).' using errcode = 'P0036';
    end if;
    new.surface_m2 := round(v_surface::numeric, 0);
    new.longueur_m := round(st_perimeter(v_geom::geography)::numeric, 1);
  else
    new.longueur_m := null;
    new.surface_m2 := null;
  end if;
  return new;
end;
$$;
revoke all on function public.objets_carte_controle() from public, anon, authenticated;

create or replace trigger objets_carte_controle
  before insert or update on public.objets_carte
  for each row execute function public.objets_carte_controle();

alter table public.objets_carte enable row level security;

-- Politiques créées seulement si absentes : rejouable sans DROP.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'objets_carte' and policyname = 'objets_carte_select') then
    create policy objets_carte_select on public.objets_carte
      for select to authenticated
      using (public.a_capacite(contexte_id, 'incidents', 'lire'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'objets_carte' and policyname = 'objets_carte_insert') then
    create policy objets_carte_insert on public.objets_carte
      for insert to authenticated
      with check (public.a_capacite(contexte_id, 'incidents', 'creer'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'objets_carte' and policyname = 'objets_carte_update') then
    create policy objets_carte_update on public.objets_carte
      for update to authenticated
      using (public.a_capacite(contexte_id, 'incidents', 'modifier'))
      with check (public.a_capacite(contexte_id, 'incidents', 'modifier'));
  end if;
end $$;

-- Pas de suppression : aucune politique ni aucun droit DELETE pour les rôles applicatifs.
revoke all on public.objets_carte from public, anon, authenticated;
grant select on public.objets_carte to authenticated;
grant insert (id, contexte_id, incident_id, nature, calque, libelle, description, symbole, geometrie)
  on public.objets_carte to authenticated;
grant update (calque, libelle, description, symbole, geometrie, retire_le)
  on public.objets_carte to authenticated;
