-- Kapás közösség: a horgász saját vize / vízszakasza a profilban (2026-12).
-- Az app „Mire menj?” kártyájának vízlistájából egy azonosító (pl. 'tisza-szeged'); üres = nem adta meg.
-- Pontos helyet nem tárol: csak a vízszakasz nevét, amit a felhasználó maga választ.

alter table public.profiles
  add column if not exists home_water text check (home_water is null or home_water ~ '^[a-z0-9-]{2,40}$');

-- a tulajdonos maga írhatja (a 0001 oszloponként adja az update jogot)
grant update (home_water) on public.profiles to authenticated;
