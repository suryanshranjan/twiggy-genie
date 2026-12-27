/** Plain SQL, safe to run repeatedly. All money is whole rupees, as in the dataset. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text,                       -- null for eval users: they can never log in
  name          text NOT NULL,
  diet          text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens     text[] NOT NULL DEFAULT '{}',
  budget        int CHECK (budget > 0),
  city          text NOT NULL,
  address       text NOT NULL,
  lat           double precision NOT NULL,
  lng           double precision NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tokens (
  token_hash text PRIMARY KEY,              -- sha256; the token itself is never stored
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('session','mcp')),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  city        text NOT NULL,
  cuisine     text NOT NULL,
  description text NOT NULL,                -- untrusted: never leaves the database layer
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  rating      double precision NOT NULL,
  open_hours  text NOT NULL,
  is_open     boolean NOT NULL,
  price_band  int NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city ON restaurants(city);

CREATE TABLE IF NOT EXISTS dishes (
  id            text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  name          text NOT NULL,
  veg_type      text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
  jain_friendly boolean NOT NULL,
  spice_level   int NOT NULL,
  allergens     text[] NOT NULL,
  price         int NOT NULL,
  prep_minutes  int NOT NULL,
  rating        double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);

-- One cart per user, holding dishes from one restaurant.
CREATE TABLE IF NOT EXISTS carts (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id),
  limits        jsonb NOT NULL DEFAULT '{}'  -- limits for this order only, e.g. {"max_total":300}
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id  uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id  text NOT NULL REFERENCES dishes(id),
  quantity int  NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  PRIMARY KEY (user_id, dish_id)
);

-- A cart that is shared with friends. It ends with the cart, after a day, or when the host closes it.
CREATE TABLE IF NOT EXISTS groups (
  host_id    uuid PRIMARY KEY REFERENCES carts(user_id) ON DELETE CASCADE,
  code       text NOT NULL UNIQUE,          -- the secret part of the link
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS group_additions (
  host_id    uuid NOT NULL REFERENCES groups(host_id) ON DELETE CASCADE,
  dish_id    text NOT NULL REFERENCES dishes(id),
  guest_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  quantity   int  NOT NULL,
  PRIMARY KEY (host_id, dish_id, guest_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id          text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,                -- exactly what the user was shown
  step        int  NOT NULL CHECK (step IN (1, 2)),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE TABLE IF NOT EXISTS orders (
  id              text PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  confirmation_id text NOT NULL UNIQUE REFERENCES confirmations(id),
  restaurant_id   text NOT NULL REFERENCES restaurants(id),
  address         text NOT NULL,
  total           int  NOT NULL,
  eta_minutes     int  NOT NULL,
  placed_at       timestamptz NOT NULL DEFAULT now(),
  cancelled_at    timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, placed_at DESC);
CREATE TABLE IF NOT EXISTS order_items (
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id  text NOT NULL REFERENCES dishes(id),
  name     text NOT NULL,                   -- name and price as they were when ordered
  price    int  NOT NULL,
  quantity int  NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);

CREATE TABLE IF NOT EXISTS chats (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  messages   json NOT NULL DEFAULT '[]',   -- json, not jsonb: jsonb reorders keys, which defeats prompt caching
  pending    text,                          -- confirmation id shown in the last reply, if any
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- How often each user or address did something. See src/lib/rate-limit.ts.
CREATE TABLE IF NOT EXISTS rate_limits (
  key       text PRIMARY KEY,
  count     int NOT NULL,
  resets_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_user ON chats(user_id, updated_at DESC);
`;
