import type { ProfileInput } from "./users";

/** Public test logins, listed in the README and on the login page. Each login gets its own private copy (see logIn). */
export const DEMO_PASSWORD = "twiggy-demo";
export const DEMO_ACCOUNTS: { email: string; name: string; about: string; profile: ProfileInput }[] = [
  { email: "asha@twiggy.test", name: "Asha", about: "Veg, no peanut, Bengaluru",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", area: "Indiranagar", budget: 500 } },
  { email: "rohan@twiggy.test", name: "Rohan", about: "Non-veg, no shellfish, Mumbai",
    profile: { diet: "nonveg", allergens: ["shellfish"], city: "Mumbai", area: "Bandra West", budget: 800 } },
  { email: "jinal@twiggy.test", name: "Jinal", about: "Jain, Pune",
    profile: { diet: "jain", allergens: [], city: "Pune", area: "Koregaon Park" } },
];

export const isTestLogin = (email: string, password: string) =>
  password === DEMO_PASSWORD && DEMO_ACCOUNTS.some((d) => d.email === email.trim().toLowerCase());
