import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'

// Routes that require an active Supabase session
const PROTECTED = ['/chat', '/stats']

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Only run protection logic for guarded routes
  const isProtected = PROTECTED.some(
    (route) => pathname === route || pathname.startsWith(route + '/')
  )
  if (!isProtected) return NextResponse.next()

  let response = NextResponse.next({
    request: { headers: request.headers },
  })

  // Create a Supabase client that can read/refresh session cookies inline
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // getUser() validates the JWT — getSession() trusts the cookie blindly
  return supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) {
      const loginUrl = request.nextUrl.clone()
      loginUrl.pathname = '/login'
      loginUrl.searchParams.set('next', pathname)
      return NextResponse.redirect(loginUrl)
    }
    return response
  })
}

export const config = {
  matcher: ['/chat/:path*', '/stats/:path*'],
}
