import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toggleFollow, followStatus } from '../user.action';
import { toggleLike, createComment } from '../post.action';

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma: any = {
    user: { findUnique: vi.fn() },
    follows: { findUnique: vi.fn(), delete: vi.fn(), create: vi.fn() },
    notification: { create: vi.fn() },
    post: { findUnique: vi.fn() },
    like: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
    comment: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  mockPrisma.$transaction.mockImplementation(async (arg: any) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    const tx = {
      like: { create: mockPrisma.like.create, delete: mockPrisma.like.delete },
      notification: { create: mockPrisma.notification.create },
      comment: { create: mockPrisma.comment.create },
    };
    return arg(tx);
  });
  return { mockPrisma };
});

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@clerk/nextjs/server', () => ({ auth: mockAuth, currentUser: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

describe('graph rules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: 'clerk-1' });
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1', username: 'alice', clerkId: 'clerk-1' });
  });

  it('does not allow self-follow', async () => {
    const result = await toggleFollow('user-1');
    expect(result).toBe('There was an error');
    expect(mockPrisma.follows.create).not.toHaveBeenCalled();
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
  });

  it('returns follow status false for a non-followed user', async () => {
    mockPrisma.follows.findUnique.mockResolvedValue(null);
    const status = await followStatus('user-2');
    expect(status).toBe(false);
  });

  it('unlikes when a duplicate like hits the unique constraint', async () => {
    const dupErr: any = new Error('Unique constraint failed');
    dupErr.code = 'P2002';
    mockPrisma.like.create.mockRejectedValue(dupErr);
    mockPrisma.like.delete.mockResolvedValue({});
    mockPrisma.post.findUnique.mockResolvedValue({ authorId: 'user-2' });

    const result = await toggleLike('post-1');
    expect(result).toEqual({ success: true });
    expect(mockPrisma.like.delete).toHaveBeenCalled();
  });

  it('creates a notification when liking someone else post', async () => {
    mockPrisma.like.create.mockResolvedValue({});
    mockPrisma.notification.create.mockResolvedValue({});
    mockPrisma.post.findUnique.mockResolvedValue({ authorId: 'user-2' });

    const result = await toggleLike('post-1');
    expect(result).toEqual({ success: true });
    expect(mockPrisma.notification.create).toHaveBeenCalled();
  });

  it('does not create a notification when liking own post', async () => {
    mockPrisma.like.create.mockResolvedValue({});
    mockPrisma.post.findUnique.mockResolvedValue({ authorId: 'user-1' });

    const result = await toggleLike('post-1');
    expect(result).toEqual({ success: true });
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
  });

  it('creates a notification when commenting on someone else post', async () => {
    mockPrisma.post.findUnique.mockResolvedValue({ authorId: 'user-2' });
    mockPrisma.comment.create.mockResolvedValue({ id: 'c-1', content: 'hi' });

    const result = await createComment('post-1', 'hi');
    expect(result).toEqual({ success: true, comment: { id: 'c-1', content: 'hi' } });
    expect(mockPrisma.notification.create).toHaveBeenCalled();
  });

  it('does not create a notification when commenting on own post', async () => {
    mockPrisma.post.findUnique.mockResolvedValue({ authorId: 'user-1' });
    mockPrisma.comment.create.mockResolvedValue({ id: 'c-2', content: 'hi' });

    const result = await createComment('post-1', 'hi');
    expect(result).toEqual({ success: true, comment: { id: 'c-2', content: 'hi' } });
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
  });
});