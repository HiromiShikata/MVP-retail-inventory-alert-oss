import { api } from "../../../api/client";

export const dashboardRepository = {
  read: () => api.dashboard(),
  createOrderFromAlert: (alertId: string) => api.createOrderFromAlert(alertId),
};
