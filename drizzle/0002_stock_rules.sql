-- stock_level is always the sum of stock_movement: this trigger is the only thing that writes it.
CREATE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.delta > 0 THEN
    INSERT INTO stock_level (sku_id, location_id, quantity) VALUES (NEW.sku_id, NEW.location_id, NEW.delta)
    ON CONFLICT (sku_id, location_id) DO UPDATE SET quantity = stock_level.quantity + excluded.quantity;
  ELSE
    UPDATE stock_level SET quantity = quantity + NEW.delta
    WHERE sku_id = NEW.sku_id AND location_id = NEW.location_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Not enough stock at this location'; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_movement_apply AFTER INSERT ON stock_movement
FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();
--> statement-breakpoint
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The stock log is permanent; add a correction instead';
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_movement_permanent BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_movement
FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
