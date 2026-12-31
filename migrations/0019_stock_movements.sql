CREATE TABLE IF NOT EXISTS stock_movements (
  tenant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  kind TEXT NOT NULL,
  on_hand_delta INTEGER NOT NULL,
  in_transit_delta INTEGER NOT NULL,
  on_order_delta INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stock_movements_lookup_idx ON stock_movements(tenant_id, store_id, product_id, occurred_on);
INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta)
SELECT tenant_id,store_id,product_id,as_of,'opening',on_hand,in_transit,on_order FROM stock_snapshots;
