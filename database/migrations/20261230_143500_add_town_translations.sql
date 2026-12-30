-- Add English and Tamil translations for all four towns.
INSERT INTO translations (lang, trans_key, trans_value) VALUES
  ('en', 'town.chinthamani', 'Chinthamani'),
  ('en', 'town.puliyangudi', 'Puliyangudi'),
  ('en', 'town.vasudevanallur', 'Vasudevanallur'),
  ('en', 'town.singilipatti', 'Singilipatti'),
  ('ta', 'town.chinthamani', 'சிந்தாமணி'),
  ('ta', 'town.puliyangudi', 'புளியங்குடி'),
  ('ta', 'town.vasudevanallur', 'வாசுதேவநல்லூர்'),
  ('ta', 'town.singilipatti', 'சிங்கிலிப்பட்டி')
ON DUPLICATE KEY UPDATE trans_value = VALUES(trans_value);
