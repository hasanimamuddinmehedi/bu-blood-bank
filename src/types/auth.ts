export type AuthActionState = {
  error?: string;
  success?: string;
  fieldErrors?: Record<string, string>;
};

export const initialAuthActionState: AuthActionState = {};
