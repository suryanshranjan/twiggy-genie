import { search } from "@/commerce/catalog";
import { requireUser, route } from "@/lib/http";
import { searchFilters } from "@/lib/search-filters";

// For example: GET /api/restaurants?cuisine=Biryani&veg_only=true&max_price=300&max_eta_minutes=40
export const GET = (request: Request) => route(async () =>
  search(await requireUser(), searchFilters.parse(Object.fromEntries(new URL(request.url).searchParams))));
