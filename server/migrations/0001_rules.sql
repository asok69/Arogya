-- Stock changes only through a movement. The check on batches stops it going below zero.
CREATE TRIGGER stock_movement_applies AFTER INSERT ON stock_movements BEGIN
  UPDATE batches SET qty_on_hand = qty_on_hand + NEW.qty_units WHERE id = NEW.batch_id;
END;
--> statement-breakpoint
CREATE TRIGGER batch_starts_empty BEFORE INSERT ON batches WHEN NEW.qty_on_hand <> 0 BEGIN
  SELECT RAISE(ABORT, 'a new batch must start at zero');
END;
--> statement-breakpoint
CREATE TRIGGER stock_movement_no_update BEFORE UPDATE ON stock_movements BEGIN SELECT RAISE(ABORT, 'stock movements are permanent'); END;
--> statement-breakpoint
CREATE TRIGGER stock_movement_no_delete BEFORE DELETE ON stock_movements BEGIN SELECT RAISE(ABORT, 'stock movements are permanent'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'the audit log is permanent'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'the audit log is permanent'); END;
--> statement-breakpoint
CREATE TRIGGER sales_no_delete BEFORE DELETE ON sales BEGIN SELECT RAISE(ABORT, 'bills are permanent'); END;
--> statement-breakpoint
CREATE TRIGGER sales_only_void BEFORE UPDATE ON sales
WHEN OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL OR OLD.total_paisa <> NEW.total_paisa OR OLD.credit_paisa <> NEW.credit_paisa
  OR OLD.customer_id IS NOT NEW.customer_id OR OLD.bill_seq <> NEW.bill_seq OR OLD.fiscal_year <> NEW.fiscal_year OR OLD.business_date <> NEW.business_date
BEGIN SELECT RAISE(ABORT, 'a saved bill can only be voided'); END;
--> statement-breakpoint
CREATE TRIGGER sale_items_no_update BEFORE UPDATE ON sale_items BEGIN SELECT RAISE(ABORT, 'bills are permanent'); END;
--> statement-breakpoint
CREATE TRIGGER sale_items_no_delete BEFORE DELETE ON sale_items BEGIN SELECT RAISE(ABORT, 'bills are permanent'); END;
