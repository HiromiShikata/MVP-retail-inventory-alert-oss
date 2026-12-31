ALTER TABLE roles ADD COLUMN tenant_id TEXT;
ALTER TABLE roles ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom';
INSERT OR IGNORE INTO roles(id,name,tenant_id,kind) VALUES ('super-admin','SuperAdmin',NULL,'super-admin'),('owner','Owner',NULL,'owner');
UPDATE users SET role_id='owner' WHERE role_id='tenant-admin';
UPDATE users SET role_id='super-admin' WHERE role_id='superuser';
DELETE FROM role_permissions WHERE role_id IN ('tenant-admin','superuser');
DELETE FROM roles WHERE id IN ('tenant-admin','superuser');
UPDATE roles SET tenant_id='T-SAMPLE',kind='custom' WHERE id IN ('field-staff','cross-manager','general-manager','scoped-admin');
DELETE FROM roles WHERE id='scoped-admin' AND NOT EXISTS (SELECT 1 FROM users WHERE role_id='scoped-admin');
DELETE FROM role_permissions WHERE role_id IN ('field-staff','cross-manager','general-manager','scoped-admin','owner','super-admin');
INSERT OR IGNORE INTO role_permissions(role_id,permission_id) VALUES
 ('field-staff','data-import'),('field-staff','ordering'),('field-staff','price-change'),('field-staff','voucher-confirmation'),
 ('cross-manager','data-import'),('cross-manager','ordering'),('cross-manager','price-change'),('cross-manager','voucher-confirmation'),
 ('general-manager','data-import'),('general-manager','ordering'),('general-manager','price-change'),('general-manager','voucher-confirmation'),('general-manager','organization-management'),
 ('scoped-admin','data-import'),('scoped-admin','ordering'),('scoped-admin','price-change'),('scoped-admin','voucher-confirmation'),('scoped-admin','user-management'),
 ('owner','user-management'),('owner','role-management'),('owner','organization-management'),('owner','data-import'),('owner','ordering'),('owner','price-change'),('owner','voucher-confirmation'),
 ('super-admin','user-management'),('super-admin','role-management'),('super-admin','organization-management'),('super-admin','data-import'),('super-admin','ordering'),('super-admin','price-change'),('super-admin','voucher-confirmation'),('super-admin','tenant-switching');
