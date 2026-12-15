type Address = {
  street: string | null;
  municipality: string | null;
  state: string | null;
};

/** Suggest only a registered, complete institutional address; never assume a delivery site. */
export function institutionalAddress(data: Address | null): string {
  const street = data?.street?.trim();
  const municipality = data?.municipality?.trim();
  const state = data?.state?.trim();
  if (!street || !municipality || !state) return "";
  return `${street}, ${municipality} - ${state}`;
}
