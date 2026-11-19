-- Devise du prix de chaque trajet (le budget est converti en euros à l'affichage, au taux de référence BCE).
-- À exécuter une fois dans l'éditeur SQL de Supabase, après 20261105120000_mes_voyages.sql.
alter table public.user_trip_legs
  add column price_currency text not null default 'EUR'
  check (price_currency in ('EUR', 'GBP', 'CHF', 'CZK', 'PLN', 'HUF', 'RON', 'SEK', 'DKK', 'NOK', 'ISK', 'USD'));
