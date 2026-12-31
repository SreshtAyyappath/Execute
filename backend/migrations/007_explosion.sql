ALTER TABLE users DROP CONSTRAINT users_effect_check,
  ADD CONSTRAINT users_effect_check CHECK (effect IN ('instant','fade','strike','fire','explosion'));
