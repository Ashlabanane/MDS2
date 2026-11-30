import { NextResponse, type NextRequest } from "next/server";

/**
 * Redirige vers /login quand aucun cookie de session n'est présent.
 * La validité de la session est vérifiée côté serveur par chaque route API.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === "/login" || req.cookies.has("mds_session")) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next|icons|manifest.webmanifest|sw.js|offline.html|placeholder.svg|favicon.ico).*)"],
};
