const fastHashPrefix = "fast-test-hash$";

export const fastPasswordHashModule = {
  hashPassword: async (password: string): Promise<string> => `${fastHashPrefix}${password}`,
  verifyPassword: async (password: string, storedHash: string): Promise<boolean> => storedHash === `${fastHashPrefix}${password}`,
};
