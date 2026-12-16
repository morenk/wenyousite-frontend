"use client";

import { Suspense, useDeferredValue, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { lazyWithRetry } from "@/components/shared/lazy-with-retry";
import { useMe } from "@/api/hooks/use-me";
import { UsernameEdit } from "@/components/user/username-edit";
import {
  BioEditor,
  LevelDetails,
  PrivacyEditor,
  privacyFields,
} from "@/components/user/profile-settings-editors";
import { SettingsDialog, SettingsGroup, SettingsRow, type SettingsDialogProps } from "@/components/user/settings-controls";
import { UserAvatar } from "@/components/shared/user-avatar";
import { ProfileCover } from "@/components/user/profile-cover";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadError } from "@/components/shared/load-error";

function settingLoadError({ onClose, returnFocus }: Pick<SettingsDialogProps, "onClose" | "returnFocus">, action: ReactNode) {
  return (
    <SettingsDialog title="此项设置加载失败" onClose={onClose} returnFocus={returnFocus}>
      <div className="flex justify-end">{action}</div>
    </SettingsDialog>
  );
}

// 首屏只展示摘要，裁剪、工具栏和账号管理随对应入口加载。
const AvatarUploader = lazyWithRetry(async () => ({
  default: (await import("@/components/user/avatar-uploader")).AvatarUploader,
}), settingLoadError);
const ProfileCoverUploader = lazyWithRetry(async () => ({
  default: (await import("@/components/user/profile-cover-uploader")).ProfileCoverUploader,
}), settingLoadError);
const EditorToolbarSettings = lazyWithRetry(async () => ({
  default: (await import("@/components/user/editor-toolbar-settings")).EditorToolbarSettings,
}), settingLoadError);
const AccountSecurityPanel = lazyWithRetry(async () => ({
  default: (await import("@/components/user/account-security-panel")).AccountSecurityPanel,
}), settingLoadError);

type Editor =
  | "toolbar"
  | "avatar"
  | "username"
  | "bio"
  | "cover"
  | "privacy"
  | "level"
  | "sessions"
  | "blocked"
  | "delete";

export function ProfileEditForm() {
  const { data: me, isLoading, error, refetch } = useMe();
  const [requested, setRequested] = useState<Editor | null>(null);
  const ready = useDeferredValue(requested);
  const editor = ready === requested ? ready : null;
  const opening = requested !== ready ? requested : null;
  const returnFocus = useRef<HTMLElement | null>(null);
  const open = (value: Editor, event: MouseEvent<HTMLButtonElement>) => {
    returnFocus.current = event.currentTarget;
    setRequested(value);
  };
  const close = () => {
    setRequested(null);
    requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }));
  };

  // 仅首次有资料或锚点实际变化时定位，后台刷新不打断浏览或编辑。
  const hasProfile = !!me;
  useEffect(() => {
    if (!hasProfile) return;
    let frame: number | undefined;
    let lastAnchor: string | undefined;
    const scrollToSetting = () => {
      let anchor = window.location.hash.slice(1);
      if (anchor === "profile-appearance") {
        anchor = "appearance";
        window.history.replaceState(window.history.state, "", "/me#appearance");
      }
      if (lastAnchor === anchor) return;
      lastAnchor = anchor;
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (["appearance", "privacy", "security", "preferences"].includes(anchor)) {
        frame = requestAnimationFrame(() =>
          document.getElementById(anchor)?.scrollIntoView({ block: "nearest" }),
        );
      }
    };
    scrollToSetting();
    window.addEventListener("hashchange", scrollToSetting);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", scrollToSetting);
    };
  }, [hasProfile]);

  if (isLoading && !me) {
    return (
      <div
        role="status"
        aria-label="正在加载设置"
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-4"
      >
        {[0, 1].map((item) => (
          <div key={item} className="space-y-3">
            <Skeleton className="h-5 w-24 rounded-[var(--radius-compact)]" />
            <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
            <Skeleton className="h-16 w-full rounded-[var(--radius-card)]" />
          </div>
        ))}
      </div>
    );
  }
  if (!me) return <LoadError title="设置加载失败" onRetry={() => void refetch()} />;

  const enabledPrivacy = privacyFields
    .filter(({ name }) => me[name])
    .map(({ label }) => label.replace(/^公开/, ""));
  const privacySummary = enabledPrivacy.length
    ? enabledPrivacy.join("、")
    : "最近回复、参与主题帖、收藏均不公开";
  const email = me.email
    ? `${me.email.charAt(0)}***@${me.email.split("@")[1]}`
    : "未设置";
  const editorProps = { me, onClose: close, returnFocus };

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          设置刷新失败
          <Button variant="link" size="compact" onClick={() => void refetch()}>
            重试
          </Button>
        </p>
      ) : null}
      <div
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] items-start gap-4"
        onKeyDown={(event) => {
          if (opening && event.key === "Escape") setRequested(null);
        }}
      >
        <div className="min-w-0 space-y-4">
          <SettingsGroup id="public-profile" title="个人资料" icon="navigation.profile">
            <SettingsRow
              label="头像"
              opening={opening === "avatar"}
              onClick={(event) => open("avatar", event)}
              value={
                <UserAvatar
                  name={me.username}
                  src={me.avatar}
                  display={me.avatarDisplay}
                  className="ml-auto size-10 @max-[15rem]:ml-0"
                />
              }
            />
            <SettingsRow
              label="用户名"
              onClick={(event) => open("username", event)}
              value={me.username}
            />
            <SettingsRow
              label="个人简介"
              onClick={(event) => open("bio", event)}
              value={<span className="line-clamp-2">{me.bio || "未填写"}</span>}
            />
            <SettingsRow
              id="appearance"
              label="主页背景"
              opening={opening === "cover"}
              onClick={(event) => open("cover", event)}
              value={
                me.profileCover ? (
                  <span className="ml-auto block w-24 max-w-full overflow-hidden rounded-[var(--radius-compact)] @max-[15rem]:ml-0">
                    <ProfileCover cover={me.profileCover} username={me.username} />
                  </span>
                ) : (
                  "未设置"
                )
              }
            />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow
              label="等级与创作激励"
              value={<span className="font-utility tabular-nums">Lv.{me.level}</span>}
              onClick={(event) => open("level", event)}
            />
          </SettingsGroup>
          <SettingsGroup id="preferences" title="偏好设置" icon="action.settings">
            <SettingsRow
              label="编辑器工具栏"
              value="本机"
              opening={opening === "toolbar"}
              onClick={(event) => open("toolbar", event)}
            />
          </SettingsGroup>
        </div>

        <div className="min-w-0 space-y-4">
          <SettingsGroup title="隐私与关系" icon="action.show">
            <SettingsRow
              id="privacy"
              label="主页公开范围"
              onClick={(event) => open("privacy", event)}
              value={<span className="block text-balance break-keep">{privacySummary}</span>}
            />
            <SettingsRow
              label="黑名单"
              opening={opening === "blocked"}
              onClick={(event) => open("blocked", event)}
            />
          </SettingsGroup>
          <SettingsGroup id="security" title="账号与安全" icon="action.lock">
            <SettingsRow label="邮箱" value={email} href="/me/email" />
            <SettingsRow label="密码" href="/me/password" />
            <SettingsRow
              label="登录终端"
              opening={opening === "sessions"}
              onClick={(event) => open("sessions", event)}
            />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow
              label="注销账号"
              destructive
              opening={opening === "delete"}
              onClick={(event) => open("delete", event)}
            />
          </SettingsGroup>
        </div>
      </div>

      <Suspense fallback={null}>
        {editor === "avatar" ? (
          <AvatarUploader
            username={me.username}
            avatar={me.avatar}
            avatarDisplay={me.avatarDisplay}
            onClose={close}
            returnFocus={returnFocus}
          />
        ) : null}
        {editor === "username" ? (
          <UsernameEdit currentUsername={me.username} onClose={close} returnFocus={returnFocus} />
        ) : null}
        {editor === "toolbar" ? <EditorToolbarSettings onClose={close} returnFocus={returnFocus} /> : null}
        {editor === "bio" ? <BioEditor {...editorProps} /> : null}
        {editor === "cover" ? (
          <ProfileCoverUploader
            username={me.username}
            avatar={me.avatar}
            avatarDisplay={me.avatarDisplay}
            profileCover={me.profileCover}
            onClose={close}
            returnFocus={returnFocus}
          />
        ) : null}
        {editor === "privacy" ? <PrivacyEditor {...editorProps} /> : null}
        {editor === "level" ? <LevelDetails {...editorProps} /> : null}
        {editor === "sessions" || editor === "blocked" || editor === "delete" ? (
          <AccountSecurityPanel view={editor} onClose={close} returnFocus={returnFocus} />
        ) : null}
      </Suspense>
    </div>
  );
}
