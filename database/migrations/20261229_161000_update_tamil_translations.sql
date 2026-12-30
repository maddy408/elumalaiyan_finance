-- Update Tamil app title to ஏழுமலையான் சீட்டு and add missing Tamil/English nav translations.
INSERT INTO translations (lang, trans_key, trans_value) VALUES
  ('en', 'nav.daily_collection', 'Daily'),
  ('en', 'nav.weekly_collection', 'Weekly'),
  ('en', 'nav.monthly_collection', 'Monthly'),
  ('en', 'nav.finance', 'Finance'),
  ('ta', 'app.title', 'ஏழுமலையான் சீட்டு'),
  ('ta', 'nav.daily_collection', 'தினசரி'),
  ('ta', 'nav.weekly_collection', 'வாராந்திரம்'),
  ('ta', 'nav.monthly_collection', 'மாதாந்திரம்'),
  ('ta', 'nav.finance', 'நிதி')
ON DUPLICATE KEY UPDATE trans_value = VALUES(trans_value);
