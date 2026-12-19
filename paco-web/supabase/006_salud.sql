-- Pawco 006 · Registros de salud además de las vacunas: desparasitación, visitas al veterinario,
-- medicación, peso y cuidados (baño, peluquería…). Tabla nueva; no modifica las existentes.
BEGIN;

CREATE TABLE public.paco_health_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 pet_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('DEWORMING','VET_VISIT','MEDICATION','WEIGHT','CARE')),
 title text NOT NULL CHECK(char_length(trim(title)) BETWEEN 1 AND 100),
 happened_on date NOT NULL,
 next_due_on date,
 weight numeric CHECK(weight BETWEEN 0.1 AND 120),
 notes text NOT NULL DEFAULT '' CHECK(char_length(notes) <= 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(pet_id,owner_id) REFERENCES public.paco_pets(id,owner_id) ON DELETE CASCADE,
 CHECK(next_due_on IS NULL OR next_due_on >= happened_on),
 CHECK(kind <> 'WEIGHT' OR weight IS NOT NULL)
);

CREATE INDEX paco_health_pet_date ON public.paco_health_records(pet_id,happened_on DESC,id);
CREATE INDEX paco_health_pet_owner ON public.paco_health_records(pet_id,owner_id);
CREATE INDEX paco_health_owner_due ON public.paco_health_records(owner_id,next_due_on);

CREATE FUNCTION public.paco_health_rules() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE born date; total integer; today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.pet_id<>OLD.pet_id OR NEW.kind<>OLD.kind OR NEW.created_at<>OLD.created_at) THEN
  RAISE EXCEPTION 'PACO_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 SELECT birth_date INTO born FROM public.paco_pets WHERE id=NEW.pet_id AND owner_id=NEW.owner_id FOR KEY SHARE;
 IF born IS NULL THEN RAISE EXCEPTION 'PACO_NOT_FOUND' USING ERRCODE='23514'; END IF;
 -- La fecha local del usuario puede ir un día por delante de UTC (ver 005).
 IF NEW.happened_on<born OR NEW.happened_on>today + 1 THEN RAISE EXCEPTION 'PACO_INVALID_HEALTH_DATE' USING ERRCODE='23514'; END IF;
 IF NEW.next_due_on IS NOT NULL AND NEW.next_due_on<NEW.happened_on THEN RAISE EXCEPTION 'PACO_INVALID_HEALTH_DUE_DATE' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT count(*) INTO total FROM public.paco_health_records WHERE pet_id=NEW.pet_id AND id<>NEW.id;
  IF total>=1000 THEN RAISE EXCEPTION 'PACO_HEALTH_LIMIT' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER paco_health_rules BEFORE INSERT OR UPDATE ON public.paco_health_records FOR EACH ROW EXECUTE FUNCTION public.paco_health_rules();

ALTER TABLE public.paco_health_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY health_read ON public.paco_health_records FOR SELECT TO authenticated USING(owner_id=(SELECT auth.uid()));
CREATE POLICY health_insert ON public.paco_health_records FOR INSERT TO authenticated WITH CHECK(owner_id=(SELECT auth.uid()));
CREATE POLICY health_update ON public.paco_health_records FOR UPDATE TO authenticated USING(owner_id=(SELECT auth.uid())) WITH CHECK(owner_id=(SELECT auth.uid()));
CREATE POLICY health_delete ON public.paco_health_records FOR DELETE TO authenticated USING(owner_id=(SELECT auth.uid()));
REVOKE ALL ON public.paco_health_records FROM anon,authenticated;
GRANT SELECT ON public.paco_health_records TO authenticated;
GRANT INSERT(id,pet_id,kind,title,happened_on,next_due_on,weight,notes) ON public.paco_health_records TO authenticated;
GRANT UPDATE(title,happened_on,next_due_on,weight,notes) ON public.paco_health_records TO authenticated;
GRANT DELETE ON public.paco_health_records TO authenticated;
GRANT ALL ON public.paco_health_records TO service_role;
REVOKE ALL ON FUNCTION public.paco_health_rules() FROM PUBLIC, anon, authenticated;
COMMIT;
