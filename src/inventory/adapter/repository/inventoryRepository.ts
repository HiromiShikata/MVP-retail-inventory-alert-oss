import { api } from "../../../api/client";

export const inventoryRepository = {
  read: () => api.inventory(),
};
