-- Pawco 005 · La fecha "de hoy" del usuario puede ir un día por delante de UTC.
-- Antes, en España entre las 00:00 y las 02:00 (y en cualquier zona al este de UTC),
-- guardar algo con la fecha local de hoy fallaba con PACO_INVALID_DATE.
-- Se admite como máximo un día de adelanto. No cambia tablas, permisos ni datos.
-- Es seguro ejecutarla más de una vez.
BEGIN;
CREATE OR REPLACE FUNCTION public.paco_pet_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE allowed integer; count_pets integer; today date := (now() AT TIME ZONE 'UTC')::date; latest date := (now() AT TIME ZONE 'UTC')::date + 1;
BEGIN
 IF NEW.birth_date>latest OR NEW.birth_date<(today-interval '40 years')::date THEN RAISE EXCEPTION 'PACO_INVALID_DATE' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.created_at<>OLD.created_at) THEN RAISE EXCEPTION 'PACO_IMMUTABLE' USING ERRCODE='23514'; END IF;
 SELECT max_pets INTO allowed FROM public.paco_profiles WHERE user_id=NEW.owner_id FOR UPDATE;
 IF allowed IS NULL THEN RAISE EXCEPTION 'PACO_PROFILE_MISSING' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT count(*) INTO count_pets FROM public.paco_pets WHERE owner_id=NEW.owner_id AND id<>NEW.id;
  IF count_pets>=allowed THEN RAISE EXCEPTION 'PACO_PET_LIMIT' USING ERRCODE='23514'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.paco_memories WHERE pet_id=NEW.id AND event_date<NEW.birth_date) THEN RAISE EXCEPTION 'PACO_BIRTH_AFTER_MEMORY' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.paco_memory_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE born date; allowed integer; count_memories integer;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.pet_id<>OLD.pet_id OR NEW.created_at<>OLD.created_at) THEN RAISE EXCEPTION 'PACO_IMMUTABLE' USING ERRCODE='23514'; END IF;
 SELECT max_memories INTO allowed FROM public.paco_profiles WHERE user_id=NEW.owner_id FOR UPDATE;
 SELECT birth_date INTO born FROM public.paco_pets WHERE id=NEW.pet_id AND owner_id=NEW.owner_id FOR UPDATE;
 IF born IS NULL THEN RAISE EXCEPTION 'PACO_NOT_FOUND' USING ERRCODE='23514'; END IF;
 IF NEW.event_date<born OR NEW.event_date>(now() AT TIME ZONE 'UTC')::date + 1 THEN RAISE EXCEPTION 'PACO_INVALID_DATE' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT count(*) INTO count_memories FROM public.paco_memories WHERE pet_id=NEW.pet_id AND id<>NEW.id;
  IF count_memories>=allowed THEN RAISE EXCEPTION 'PACO_MEMORY_LIMIT' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.paco_vaccination_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE born date; today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.pet_id<>OLD.pet_id OR NEW.created_at<>OLD.created_at) THEN
  RAISE EXCEPTION 'PACO_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 SELECT birth_date INTO born FROM public.paco_pets WHERE id=NEW.pet_id AND owner_id=NEW.owner_id FOR KEY SHARE;
 IF born IS NULL THEN RAISE EXCEPTION 'PACO_NOT_FOUND' USING ERRCODE='23514'; END IF;
 IF NEW.administered_on<born OR NEW.administered_on>today + 1 THEN RAISE EXCEPTION 'PACO_INVALID_VACCINATION_DATE' USING ERRCODE='23514'; END IF;
 IF NEW.next_due_on IS NOT NULL AND NEW.next_due_on<NEW.administered_on THEN RAISE EXCEPTION 'PACO_INVALID_VACCINATION_DUE_DATE' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.paco_pet_rules(),public.paco_memory_rules(),public.paco_vaccination_rules() FROM PUBLIC, anon, authenticated;
COMMIT;
