# Socially

A full-stack social app built on Next.js 15 — sign-in, posts with images, comments, likes, follows, and a notification inbox, all backed by one consistent graph.

**Live:** https://socially-7vh2.vercel.app/

---

## Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 15 (App Router), React 18, TypeScript |
| Auth | Clerk |
| Database | PostgreSQL (Neon) via Prisma 6 |
| UI | Tailwind CSS, shadcn/ui (Radix), next-themes, framer-motion |
| Uploads | UploadThing |
| Mutations | Server Actions (20 across 4 modules) |
| Hosting | Vercel |

---

## The Interesting Part

A social feed looks simple until the graph underneath it has to stay consistent. The design choices below are the ones that mattered.

### Two identities, one user row

Clerk owns authentication, so the session holds a Clerk ID that means nothing to Postgres. On sign-in, `syncUser()` looks up the row by `clerkId` and creates it from the Clerk profile on first sight. Every action then resolves the session to a database ID through a single `getDbUserId()` helper — **no action ever trusts an ID sent from the client.**

```ts
// src/actions/user.action.ts
export async function getDbUserId() {
  const { userId: clerkId } = await auth();
  if (!clerkId) return null;
  const user = await getUserByClerkId(clerkId);
  if (!user) throw new Error('User not found');
  return user.id;
}
```

### Invariants enforced by the schema, not by code

| Rule | How it is enforced |
| --- | --- |
| One follow per pair | `@@id([followerId, followingId])` on `Follows` — a duplicate cannot exist |
| One like per user per post | `@@unique([userId, postId])` on `Like` |
| Fast comment reads | `@@index([authorId, postId])` on `Comment` |
| Fast inbox reads | `@@index([userId, createdAt])` on `Notification` |
| No orphan rows | `onDelete: Cascade` on every relation |

`Follows` has no synthetic `id`: the composite key *is* the identity, so "am I following this person" is a single primary-key lookup rather than a scan.

### Notifications written in the same transaction as the action

```ts
// src/actions/post.action.ts — a like and its notification commit together
await prisma.$transaction([
  prisma.like.create({ data: { userId, postId } }),
  ...(post.authorId !== userId
    ? [prisma.notification.create({
        data: { type: 'LIKE', userId: post.authorId, creatorId: userId, postId },
      })]
    : []),
]);
```

A comment uses an interactive transaction so the notification can reference the comment ID it just created. Because the notification lands in the same commit as the action, the feed and the inbox cannot disagree — and the `post.authorId !== userId` check means nobody is notified about their own action.

### Server Actions instead of a REST layer

20 server actions in four modules (`post`, `user`, `profile`, `notification`) replace the route handlers a REST version would need, with `revalidatePath` invalidating the feed after each mutation. File upload is the only real HTTP route: UploadThing's middleware rejects any upload without a Clerk session and caps a post image at 4 MB.

---

## Data Model

```
User ──< Post ──< Comment >── User
 │        │
 │        └──< Like >── User
 │
 ├──< Follows >── User        (composite PK: follower + following)
 └──< Notification >── User   (type: LIKE | COMMENT | FOLLOW)
```

Six models — `User`, `Post`, `Comment`, `Like`, `Follows`, `Notification` — plus a `NotificationType` enum.

---

## Running Locally

### 1. Prerequisites

- Node.js 18+
- PostgreSQL — local, or a free [Neon](https://neon.tech) database
- A [Clerk](https://clerk.com) application
- An [UploadThing](https://uploadthing.com) application

### 2. Environment

Create `.env.local`:

```env
DATABASE_URL="postgresql://user:pass@host/db"
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_..."
CLERK_SECRET_KEY="sk_..."
UPLOADTHING_TOKEN="..."
```

### 3. Install and run

```bash
npm install        # also runs `prisma generate` via postinstall
npx prisma db push # create the schema
npm run dev        # http://localhost:3000
```

---

## What I Would Improve Next

Honest list, in the order I would do it:

1. **Revalidate the page that changed.** `updateProfile` calls `revalidatePath('/profile')`, but profiles live at `/profile/[username]`, so an edited profile can serve a stale cached copy.
2. **Close the like race.** `toggleLike` reads for an existing like and then writes; two rapid clicks can both miss, and the unique index throws instead of toggling. Treat the constraint as the decision point and catch the duplicate.
3. **Paginate in the database.** `getRandomUsers` fetches every mutual and fallback candidate, concatenates both lists in memory, then slices — so cost grows with the user table. A cursor with `take`/`skip` fixes it.
4. **Ceiling on feed queries.** `getPosts` loads every post with all its comments and likes in one query; cursor pagination plus a limit on nested comments keeps the feed healthy.
5. **Tests around the graph rules.** No self-follow, no duplicate like, notify only other people's posts — exactly what a unit test pins down, and the repo has none yet.
