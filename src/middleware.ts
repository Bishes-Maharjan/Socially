import { clerkMiddleware } from '@clerk/nextjs/server';

export default clerkMiddleware(
  (auth, req) => {
    console.log('🔐 Clerk middleware running on:', req.nextUrl.pathname);
  },
  {
    // Use in-app routes instead of Clerk's hosted Account Portal, which is
    // served from accounts.<domain> and has no TLS cert on *.vercel.app.
    signInUrl: '/sign-in',
    signUpUrl: '/sign-up',
  }
);

export const config = {
  matcher: [
    // Match all routes except static files and Next.js internals
    '/((?!api/webhook|_next/static|_next/image|favicon.ico).*)',
    // Clerk auto-proxy path for production *.vercel.app hosts
    '/__clerk/:path*',
  ],
};
