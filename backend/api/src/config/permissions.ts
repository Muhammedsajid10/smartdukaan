export type Role = 'owner' | 'admin' | 'manager' | 'cashier' | 'staff';

export type Permission =
  | 'shop:view'
  | 'shop:settings:update'
  | 'members:view'
  | 'members:add'
  | 'members:update'
  | 'members:remove'
  | 'pos:create'
  | 'inventory:view'
  | 'inventory:update'
  | 'inventory:adjust'
  | 'reports:view'
  | 'expenses:create'
  | 'expenses:view'
  | 'suppliers:view'
  | 'suppliers:manage'
  | 'purchases:view'
  | 'purchases:create'
  | 'purchases:edit'
  | 'purchases:confirm'
  | 'purchases:receive'
  | 'purchases:cancel'
  | 'purchases:pay';

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: [
    'shop:view',
    'shop:settings:update',
    'members:view',
    'members:add',
    'members:update',
    'members:remove',
    'pos:create',
    'inventory:view',
    'inventory:update',
    'inventory:adjust',
    'reports:view',
    'expenses:create',
    'expenses:view',
    'suppliers:view',
    'suppliers:manage',
    'purchases:view',
    'purchases:create',
    'purchases:edit',
    'purchases:confirm',
    'purchases:receive',
    'purchases:cancel',
    'purchases:pay',
  ],
  admin: [
    'shop:view',
    'members:view',
    'members:add',
    'members:update',
    'members:remove',
    'pos:create',
    'inventory:view',
    'inventory:update',
    'inventory:adjust',
    'reports:view',
    'expenses:create',
    'expenses:view',
    'suppliers:view',
    'suppliers:manage',
    'purchases:view',
    'purchases:create',
    'purchases:edit',
    'purchases:confirm',
    'purchases:receive',
    'purchases:cancel',
    'purchases:pay',
  ],
  manager: [
    'shop:view',
    'members:view',
    'pos:create',
    'inventory:view',
    'inventory:update',
    'inventory:adjust',
    'reports:view',
    'expenses:create',
    'expenses:view',
    'suppliers:view',
    'suppliers:manage',
    'purchases:view',
    'purchases:create',
    'purchases:edit',
    'purchases:confirm',
    'purchases:receive',
    'purchases:cancel',
    'purchases:pay',
  ],
  cashier: [
    'shop:view',
    'pos:create',
    'inventory:view',
    'expenses:view',
  ],
  staff: [
    'shop:view',
    'inventory:view',
  ],
};

export const hasPermission = (role: Role, permission: Permission): boolean => {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
};

export const ROLES = Object.keys(ROLE_PERMISSIONS) as Role[];
