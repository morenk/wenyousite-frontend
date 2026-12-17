"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { MessageCircleOff } from "lucide-react";
import { ConversationLoading } from "@/components/message/conversation-loading";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useRelationshipActionScope } from "@/lib/use-relationship-action-scope";
import { useUserProfile } from "@/api/hooks/use-user-profile";
import { useDirectConversationLookup } from "@/api/hooks/use-direct-conversations";
import { useStartDirectConversation } from "@/api/hooks/use-direct-message-actions";
import { DirectMessageComposer } from "@/components/message/direct-message-composer";
import { getDirectConversationEntryCopy } from "@/components/message/direct-conversation-entry-copy";
import { UserAvatar } from "@/components/shared/user-avatar";

export default function NewDirectConversationPage() {
  const params = useParams<{ userId: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const profileQuery = useUserProfile(params.userId);
  const lookup = useDirectConversationLookup(params.userId, user?.id);
  const start = useStartDirectConversation(user?.id);
  const recipientKey = JSON.stringify([user?.id, params.userId]);
  const beginSend = useRelationshipActionScope(recipientKey);

  useEffect(() => {
    const existing = lookup.data?.conversation;
    const contactState = lookup.data?.contactState;
    if (!existing) return;
    if (contactState === "ACCEPTED" || contactState === "PENDING") {
      router.replace(`/messages/${existing.id}`);
    }
  }, [lookup.data, router]);

  if (profileQuery.isLoading || lookup.isLoading) {
    return <ConversationLoading />;
  }

  const profile = profileQuery.data;
  if (
    profileQuery.isError
    || lookup.isError
    || !profile
    || profile.isDeactivated
    || user?.id === params.userId
  ) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
        <MessageCircleOff className="h-9 w-9 opacity-50" />
        无法向该用户发起私聊
      </div>
    );
  }

  if (lookup.data?.conversation && ["ACCEPTED", "PENDING"].includes(lookup.data.contactState)) {
    return <ConversationLoading />;
  }

  const entryCopy = getDirectConversationEntryCopy({
    contactState: lookup.data?.contactState,
    canInitiate: lookup.data?.canInitiate ?? false,
    isFollowing: profile.isFollowing,
    isFollowedBy: profile.isFollowedBy,
    isBlocked: profile.isBlocked,
    isBlockedBy: profile.isBlockedBy,
  });

  if (!entryCopy.canInitiate) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
        <MessageCircleOff className="h-9 w-9 opacity-50" />
        <div className="space-y-1">
          <p className="font-medium text-foreground">{entryCopy.title}</p>
          <p>{entryCopy.description}</p>
        </div>
        <Link href={`/users/${params.userId}`} className="text-brand-strong hover:underline">
          返回用户主页
        </Link>
      </div>
    );
  }

  return (
    <section className="@container flex min-h-0 min-w-0 flex-col bg-card">
      <header className="mb-3 flex shrink-0 items-center gap-2.5 border-b border-border/70 px-4 py-3 @max-[18rem]:px-2">
        <UserAvatar name={profile.username} src={profile.avatar} display={profile.avatarDisplay} className="size-8 @max-[12rem]:hidden" />
        <p className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">给 {profile.username} 发私聊</p>
      </header>
      <DirectMessageComposer
        key={recipientKey}
        requestHint={entryCopy.composerHint}
        submitLabel={entryCopy.submitLabel}
        placeholder="礼貌地介绍一下来意…"
        onSend={async (value) => {
          const scope = beginSend();
          try {
            if (!scope.isCurrent()) return;
            const result = await start.mutateAsync({ ...value, recipientId: params.userId });
            // 请求已经提交，缓存照常更新。离开首聊页后不改写当前页面和历史。
            if (!scope.isCurrent()) return;
            toast.success(result.conversation.status === "ACCEPTED" ? "私聊已建立" : "消息请求已发送");
            router.replace(`/messages/${result.conversation.id}`);
          } catch (error) {
            if (scope.isCurrent()) throw error;
          } finally {
            scope.dispose();
          }
        }}
      />
    </section>
  );
}
