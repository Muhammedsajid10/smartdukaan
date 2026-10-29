import type { IUser } from '../models/user.model.js';
import type { IShop } from '../models/shop.model.js';
import type { IShopMembership } from '../models/shop-membership.model.js';

declare global {
  namespace Express {
    interface Request {
      user?: IUser;
      shop?: IShop;
      membership?: IShopMembership;
    }
  }
}
