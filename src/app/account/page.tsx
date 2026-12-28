"use client";

import { useState } from "react";
import Link from "next/link";
import { Bookmark, FilePenLine, Settings, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useMe } from "@/api/hooks/use-me";
import { useWallet } from "@/api/hooks/use-economy";
import { useUserRecentReplies } from "@/api/hooks/use-user-recent-replies";
import { UserAvatar } from "@/components/shared/user-avatar";
import { LevelBadge } from "@/components/shared/level-badge";
import { LoadingState } from "@/components/shared/loading-state";
import { LoadError } from "@/components/shared/load-error";
import { PageShell } from "@/components/layout/page-shell";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { buttonVariants } from "@/components/ui/button";
import { UserCreatedThreads } from "@/components/user/user-created-threads";
import { UserPlayedThreads } from "@/components/user/user-played-threads";
import { UserRecentReplies } from "@/components/user/user-recent-replies";
import { UserMomentsSection } from "@/components/moment/user-moments-section";
import { formatWenyou } from "@/lib/wenyou";
import { AppPreferences } from "@/components/user/app-preferences";
import { buildLoginHref } from "@/lib/login-redirect";

export default function AccountPage() {
  const { user, isInitialized } = useAuth();
  return <PageShell width="feed" className="space-y-4">
    <h1 className="sr-only">我的</h1>
    {!isInitialized ? <LoadingState /> : user ? <AccountContent key={user.id} userId={user.id} /> : <section className="rounded-[var(--radius-card)] bg-card p-5">
      <div className="mb-5 flex items-center gap-4"><UserAvatar name="游客" src={null} className="size-16" /><span className="text-xl font-semibold">游客</span></div>
      <div className="flex gap-3"><Link href={buildLoginHref("/account")} className={buttonVariants()}>登录</Link><Link href="/register" className={buttonVariants({ variant: "outline" })}>注册</Link></div>
    </section>}
    {!user ? <AppPreferences /> : null}
  </PageShell>;
}

function AccountContent({ userId }: { userId: string }) {
  const { data: me, isLoading, error, refetch } = useMe();
  const wallet = useWallet(userId);
  const [tab, setTab] = useState("threads");
  const shortcuts = [
    { href: "/bookmarks", label: "收藏夹", icon: Bookmark },
    { href: "/threads/create", label: "草稿箱", icon: FilePenLine },
    { href: "/wallet", label: "温油", icon: Wallet },
    { href: "/me", label: "设置", icon: Settings },
  ];
  return <>
    <section className="rounded-[var(--radius-card)] bg-card p-4">
      {isLoading ? <LoadingState className="min-h-0 py-6" /> : error || !me ? <LoadError title="资料加载失败" onRetry={() => void refetch()} /> : <>
        <div className="flex items-center gap-4">
          <Link href={`/users/${userId}`} aria-label="查看个人主页"><UserAvatar name={me.username} src={me.avatar} display={me.avatarDisplay} className="size-16 ring-4 ring-background outline outline-1 outline-border" textClassName="text-2xl" /></Link>
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1 text-center">
            <AccountStat href={`/users/${userId}/following`} value={me._count.following} label="关注" />
            <AccountStat href={`/users/${userId}/followers`} value={me._count.followers} label="粉丝" />
            <AccountStat href="/wallet" value={wallet.data ? `${formatWenyou(wallet.data.balance)} 升` : "—"} label="温油" />
          </div>
        </div>
        <div className="mb-2 mt-4 flex min-w-0 items-center gap-2"><Link className="truncate text-lg font-semibold" href={`/users/${userId}`}>{me.username}</Link><LevelBadge level={me.level} /></div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <progress className="account-progress h-1 flex-1" max={Math.max(1, (me.nextLevelExperience ?? me.experience) - me.currentLevelExperience)} value={Math.max(0, me.experience - me.currentLevelExperience)} aria-label="等级经验" />
          <span>{me.nextLevelExperience === null ? "已达最高等级" : `${me.experience} / ${me.nextLevelExperience} 经验`}</span>
        </div>
      </>}
      {wallet.error ? <button className="mt-2 min-h-11 text-sm text-brand-strong" onClick={() => void wallet.refetch()}>温油加载失败，重试</button> : null}
      <nav aria-label="我的工具" className="mt-5 grid grid-cols-4 gap-2">
        {shortcuts.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className="flex min-h-16 flex-col items-center gap-1.5 text-sm"><span className="rounded-[var(--radius-control)] bg-muted p-2 text-brand-strong"><Icon className="size-5" aria-hidden /></span>{label}</Link>)}
      </nav>
    </section>
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label="我的内容" variant="line" className="mb-2 w-full">
        <TabsTrigger value="threads">主题</TabsTrigger><TabsTrigger value="moments">动态</TabsTrigger><TabsTrigger value="played">参与</TabsTrigger><TabsTrigger value="replies">回复</TabsTrigger>
      </TabsList>
      <TabsContent value="threads"><UserCreatedThreads userId={userId} /></TabsContent>
      <TabsContent value="moments"><UserMomentsSection userId={userId} /></TabsContent>
      <TabsContent value="played"><UserPlayedThreads userId={userId} isSelf /></TabsContent>
      <TabsContent value="replies"><AccountReplies userId={userId} /></TabsContent>
    </Tabs>
  </>;
}

function AccountStat({ href, value, label }: { href: string; value: string | number; label: string }) {
  return <Link href={href} className="flex min-h-12 min-w-0 flex-col justify-center gap-1"><span className="truncate font-medium tabular-nums">{value}</span><span className="text-xs text-muted-foreground">{label}</span></Link>;
}
function AccountReplies({ userId }: { userId: string }) {
  const query = useUserRecentReplies(userId);
  return <UserRecentReplies replies={query.data ?? []} isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />;
}
