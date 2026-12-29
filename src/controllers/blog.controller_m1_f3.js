import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { BlogPost, BLOG_LIMITS } from "@/models/BlogPost_m1_f3";
import { Spot } from "@/models/Spot_m1_f1";
import { ensureSpotsSeeded } from "@/modules/module01/feature01-spot-finder/data/ensureSeed_m1_f1";
import { ok, fail } from "@/utils/http";
import { requireUser } from "@/utils/requireAuth";

function mapPost(post, userId) {
  return {
    id: String(post._id),
    title: post.title,
    body: post.body,
    authorName: post.authorName,
    spotName: post.spotName,
    spotSlug: post.spotSlug,
    likeCount: post.likedBy?.length || 0,
    likedByMe: post.likedBy?.some((id) => String(id) === userId) || false,
    commentCount: post.comments?.length || 0,
    comments: (post.comments || []).map((c) => ({
      id: String(c._id),
      authorName: c.authorName,
      body: c.body,
      createdAt: c.createdAt,
    })),
    createdAt: post.createdAt,
  };
}

export async function listBlogs(tagParam) {
  const { user, error } = await requireUser();
  if (error) return error;

  const tag = String(tagParam || "").trim().toLowerCase();
  await connectDB();
  await ensureSpotsSeeded();

  const filter = tag
    ? { $or: [{ spotSlug: tag }, { spotName: new RegExp(tag, "i") }] }
    : {};

  const posts = await BlogPost.find(filter).sort({ createdAt: -1 }).lean();
  return ok({ posts: posts.map((post) => mapPost(post, user.id)) });
}

export async function createBlog(body) {
  const { user, error } = await requireUser();
  if (error) return error;

  const title = String(body.title || "").trim();
  const content = String(body.body || "").trim();
  const spotId = String(body.spotId || "").trim();

  if (!title || !content || !spotId) {
    return fail("Title, body, and spot tag are required.", 400);
  }
  if (title.length > BLOG_LIMITS.title || content.length > BLOG_LIMITS.body) {
    return fail("Title or body exceeds character limit.", 400);
  }

  await connectDB();
  await ensureSpotsSeeded();
  const spot = await Spot.findById(spotId);
  if (!spot) return fail("Spot tag not found.", 404);

  const post = await BlogPost.create({
    title,
    body: content,
    authorId: user.id,
    authorName: user.name,
    spotId: spot._id,
    spotName: spot.name,
    spotSlug: spot.slug,
    likedBy: [],
    comments: [],
  });

  return ok({
    post: {
      id: String(post._id),
      title: post.title,
      body: post.body,
      spotName: post.spotName,
      spotSlug: post.spotSlug,
    },
  });
}

export async function toggleBlogLike(id) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Post not found.", 404);

  await connectDB();
  const post = await BlogPost.findById(id);
  if (!post) return fail("Post not found.", 404);

  const already = post.likedBy.some((uid) => String(uid) === user.id);
  if (already) {
    post.likedBy = post.likedBy.filter((uid) => String(uid) !== user.id);
  } else {
    post.likedBy.push(user.id);
  }
  await post.save();

  return ok({ likeCount: post.likedBy.length, likedByMe: !already });
}

export async function addBlogComment(id, bodyText) {
  const { user, error } = await requireUser();
  if (error) return error;
  if (!mongoose.Types.ObjectId.isValid(id)) return fail("Post not found.", 404);

  const body = String(bodyText || "").trim();
  if (!body) return fail("Comment cannot be empty.", 400);
  if (body.length > BLOG_LIMITS.comment) {
    return fail(`Comment max ${BLOG_LIMITS.comment} characters.`, 400);
  }

  await connectDB();
  const post = await BlogPost.findById(id);
  if (!post) return fail("Post not found.", 404);

  post.comments.push({
    authorId: user.id,
    authorName: user.name,
    body,
  });
  await post.save();

  const comment = post.comments[post.comments.length - 1];
  return ok({
    comment: {
      id: String(comment._id),
      authorName: comment.authorName,
      body: comment.body,
      createdAt: comment.createdAt,
    },
  });
}