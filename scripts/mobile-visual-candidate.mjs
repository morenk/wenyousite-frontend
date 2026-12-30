/** 视觉候选专用：新浏览器、阻止 SW、拦截所有 API/外部请求。没有真实登录或写入。 */
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const origin = process.env.MOBILE_VISUAL_ORIGIN ?? 'http://127.0.0.1:3187';
assert.equal(new URL(origin).hostname, '127.0.0.1', '视觉夹具仅允许本机任务预览');
const output = process.env.MOBILE_VISUAL_OUTPUT ?? '/tmp/wenyou-mobile-visual';
await mkdir(output, { recursive: true });
const user = { id: 'visual-me', username: '温柔测试员', email: 'visual@example.test', avatar: null, role: 'USER' };
const now = '2026-12-28T12:00:00Z';
const categories = ['演绎', '国策', '安科'].map((name, i) => ({id: `category-${i}`, slug: ['RPG','NATION','DICE'][i], name, isActive: true, sortOrder: i}));
const threads = ['星海旅团', '海上的来信', '骰子决定今天的旅途'].map((title, i) => ({
 id: `visual-thread-${i}`, title, category: categories[i].slug, categoryInfo: categories[i], status: 'RECRUITING', visibility: 'PUBLIC', published: true, pinned: false,
 createdAt: now, updatedAt: '2026-12-28T10:00:00Z', deletedAt: null, tipTotal: '0', owner: {id: `author-${i}`, username: ['晚风','远山','骰子猫'][i], avatar: null, level: 3},
 defaultSubthread: {id: `visual-subthread-${i}`, title: '正文', lastPostAt: null}, topicTags: [{tag:{id:`tag-${i}`,name:['太空歌剧','架空历史','轻松日常'][i]}}], _count: {members:3,players:3,posts:26},
 preview: ['旧航路尽头的信号灯熄灭了。出发前，每个人都收到一封写着自己名字的信。','两国相约，在春天的第一天交换使节。第一封国书已经送到了港口。','前方是山间小路和沿河的旧车站，来掷骰决定下一站。'][i], coverImages: [], coverMedia: null,
}));
const moments = ['今天读到的好句子','分享一张角色名片','雨后的小灵感','新故事的开头'].map((title,i)=>({
 id:`visual-moment-${i}`,authorId:user.id,author:{...user,level:4,deletedAt:null}, title, contentExcerpt:title,coverType:'TEXT',textCoverTheme:['MINT','ROSE','AMBER','LILAC'][i],coverMedia:null,imageCount:0,likeCount:2,commentCount:0,bookmarkCount:0,tipTotal:'0',viewerLiked:false,viewerBookmarked:false,createdAt:now,updatedAt:now,
}));
const profile = {...user,profileCover:null,bio:null,level:4,experience:150,currentLevelExperience:100,nextLevelExperience:200,receivedTipTotal:'12',receivedTipCount:2,showRecentReplies:true,showPlayerBadges:true,showBookmarks:true,deletedAt:null,createdAt:now,updatedAt:now,_count:{following:7,followers:9},accountStatus:'ACTIVE'};
const notifications = [0,1].map(i=>({id:`notice-${i}`,type:'reply',target:{state:'ACTIVE',kind:'post',threadId:'visual-thread-0',postId:`post-${i}`},fromUser:{id:`author-${i}`,username:['晚风','远山'][i],avatar:null},post:{id:`post-${i}`,content:['明天在港口见。','我也想加入这次旅行。'][i],parentPostId:null},thread:{id:'visual-thread-0',title:'星海旅团'},payload:null,read:false,isRead:false,createdAt:'2026-12-28T11:48:00Z',actor:{id:`author-${i}`,username:['晚风','远山'][i],avatar:null,level:3},entityType:'POST',entityId:`post-${i}`,data:{threadId:'visual-thread-0',threadTitle:'星海旅团',postId:`post-${i}`,preview:['明天在港口见。','我也想加入这次旅行。'][i]},content:['明天在港口见。','我也想加入这次旅行。'][i]}));
const conversation = {id:'visual-conversation',status:'ACCEPTED',requestDirection:null,otherUser:{id:'author-0',username:'晚风',avatar:null,level:3},unreadCount:1,createdAt:now,lastMessageAt:'2026-12-28T11:48:00Z',lastMessage:{id:'message-1',contentPreview:'明天在港口见。',hasImage:false,isRecalled:false},canSend:true,isArchived:false};
const subthread = {id:'visual-subthread-0',threadId:'visual-thread-0',title:'正文',sortOrder:0,postingPolicy:'PARTICIPANTS',version:1,lastPostAt:now,deletedAt:null,createdAt:now,bodyPost:{id:'visual-body',content:'旧航路尽头的信号灯熄灭了。出发前，每个人都收到一封写着自己名字的信。\n\n请带上你的故事，在下一站与我们相遇。',version:1,diceRolls:[]},_count:{posts:2}};
const detail = {...threads[0],ownerId:'author-0',publishedAt:now,viewCount:42,version:1,likeCount:3,defaultSubthreadId:subthread.id,subthreads:[subthread],isBookmarked:false,bookmarkId:null,isLiked:false,currentMembership:null,capabilities:{isOwner:false,canManageThread:false,canManageMembers:false,canPost:true}};
const floors = [0,1].map(i=>({id:`visual-floor-${i}`,threadId:detail.id,subthreadId:subthread.id,authorId:`author-${i}`,kind:'FLOOR',floorNumber:i+1,parentPostId:null,replyToPostId:null,clientRequestId:null,content:['我把那封信叠好，放进外套口袋。\n\n窗外的星海，一点一点亮了起来。','下一站，就在前方。'][i],version:1,createdAt:now,updatedAt:now,deletedAt:null,author:threads[i].owner,_count:{replies:0},replies:[],diceRolls:[]}));
const browser = await chromium.launch({headless:true});
const report = {apiRequests:0, blockedWrites:[], unknown:[], pages:[], errors:[], accessibility:[]};
async function scene(width, theme, signedIn=true) {
 const context = await browser.newContext({viewport:{width,height:800},deviceScaleFactor:1,isMobile:width<768,hasTouch:width<768,colorScheme:theme,serviceWorkers:'block'});
 await context.addInitScript(({theme})=>localStorage.setItem('wenyousite-theme',theme),{theme});
 await context.route('**/*',async route=>{
  const req=route.request(), url=new URL(req.url());
  if(url.origin!==origin) return route.abort('blockedbyclient');
  if(!url.pathname.startsWith('/api/')) return route.continue();
  report.apiRequests++;
  const path=url.pathname.slice('/api/v1'.length);
  const ok=(data,meta)=>route.fulfill({json:{code:0,message:'ok',data,...(meta?{meta}:{})}});
  const list=data=>ok(data,{cursor:null,hasMore:false});
  if(path==='/auth/refresh') return signedIn?ok({accessToken:'synthetic-visual-only',user}):route.fulfill({status:401,json:{code:40100,message:'未登录'}});
  if(req.method()!=='GET') { report.blockedWrites.push(`${req.method()} ${path}`); return route.fulfill({status:503,json:{code:50300,message:'视觉夹具不执行写入'}}); }
  if(path==='/meta') return ok({contractVersion:'5.47.0-dev.20261229.1',markdownContractVersion:5,maintenanceNotice:null});
  if(path==='/subscriptions') return list([]);
  if(path==='/drafts/state') return ok({drafts:[],slots:[],limit:5,autoSaveEnabled:false});
  if(path==='/thread-categories') return ok(categories);
  if(path==='/threads' && signedIn) return list(threads.map((thread,i)=>({...thread,isParticipating:i===0,isSubscribed:i!==1})));
  if(path==='/threads' || path.endsWith('/created-threads') || path.endsWith('/played-threads')) return list(threads);
  if(path==='/threads/draft') return list([]);
  if(path==='/threads/visual-thread-0') return ok(detail);
  if(path==='/threads/visual-draft') return ok({...detail,id:'visual-draft',ownerId:user.id,owner:user,published:false,capabilities:{isOwner:true,canManageThread:true,canManageMembers:true,canPost:true}});
  if(path==='/subthreads/visual-subthread-0/posts/window') return ok({items:floors,pinnedItems:[],total:2,maxNumber:2,target:null,beforeCursor:null,afterCursor:null,hasBefore:false,hasAfter:false});
  if(path.endsWith('/posts/authors')) return ok(threads.map(t=>t.owner));
  if(path.endsWith('/posts')) return list(floors);

  if(path==='/moments' || path.endsWith('/users/visual-me/moments')) return list(moments);
  if(/^\/moments\/visual-moment-\d$/.test(path)) { const item=moments[Number(path.at(-1))]; return ok({...item,content:'在窗边读完了一段故事。\n\n慢一点，也会遇见新的风景。',images:[],version:1,canEdit:true,canDelete:true,canInteract:true}); }
  if(path.endsWith('/comments')||path.endsWith('/comment-authors')||path.endsWith('/recent-replies')||path.endsWith('/replies')) return list([]);
  if(path==='/users/me'||path==='/users/visual-me') return ok(profile);
  if(path==='/wallet') return ok({balance:'41',receivedTipTotal:'12',receivedTipCount:2});
  if(path==='/notifications/unread') return ok({unreadCount:2});
  if(path==='/notifications') return list(notifications);
  if(path==='/direct-conversations/unread') return ok({total:1,unreadMessageCount:1,pendingRequestCount:0});
  if(path==='/direct-conversations') return list(url.searchParams.get('view')==='INBOX'?[conversation]:[]);
  if(path==='/direct-conversations/visual-conversation') return ok(conversation);
  // 仅提供合成本人发出的长文，不产生对方消息的已读锚点。增量保持为空。
  if(path==='/direct-conversations/visual-conversation/messages') return list(url.searchParams.has('after') ? [] : [{
   id:'message-1',conversationId:conversation.id,senderId:user.id,recipientId:conversation.otherUser.id,
   content:['明天在港口见。','北边的灯塔已经亮了。','带上刚收到的信，','还有那张旧航海图。','我会在码头等你。'].join('\n'),
   media:null,sticker:null,recalledAt:null,createdAt:conversation.lastMessageAt,
  }]);
  if(path==='/stickers' || path==='/users/me/stickers'||path==='/tags'||path.includes('bookmark-folders')) return list([]);
  if(path==='/bookmarks/folders') return ok([{id:'folder-default',name:'默认收藏夹',isDefault:true,bookmarkCount:0,createdAt:now},{id:'folder-stories',name:'想读的故事',isDefault:false,bookmarkCount:0,createdAt:now}]);
  if(path==='/post-bookmarks' && signedIn) return list(floors.map(floor=>({
   postId:floor.id,threadId:detail.id,subthreadId:subthread.id,threadTitle:detail.title,subthreadTitle:subthread.title,
   parentPostId:null,floorNumber:floor.floorNumber,replyNumber:null,preview:floor.content,createdAt:now,
  })));
  if(path==='/bookmarks') return list([]);
  if(path==='/search') return ok({threads:[],users:[],posts:[],moments:[]});
  report.unknown.push(`${req.method()} ${path}`);
  return route.fulfill({status:404,json:{code:40400,message:'此视觉夹具未提供该资源'}});
 });
 const page=await context.newPage();
 await page.clock.setFixedTime(new Date(now));
 page.on('pageerror',e=>report.errors.push({width,theme,message:e.message}));
 await page.emulateMedia({reducedMotion:'reduce'});
 return {context,page};
}
async function capture(page,path,name,width,theme) {
 await page.goto(origin+path,{waitUntil:'networkidle'});
 await page.waitForTimeout(path.includes('/edit') ? 1500 : 700);
 assert.equal(await page.getByText('页面暂时无法加载',{exact:true}).isVisible(), false, `页面错误 ${path}`);
 if(name==='moment-create') {
  const form=await page.locator('[data-slot="moment-composer-form"]').boundingBox();
  const actions=await page.locator('[data-slot="moment-composer-actions"]').boundingBox();
  assert.ok(form && form.width>=Math.min(260,width-32), '发布表单被挤压');
  assert.ok(actions && actions.y+actions.height<=800 && actions.x>=0 && actions.x+actions.width<=width, '发布动作不在可视区域');
 }
 const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('main *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left< -1)&&getComputedStyle(e).position!=='absolute';}).slice(0,8).map(e=>({tag:e.tagName,class:e.className}))}));
 if(process.env.MOBILE_VISUAL_A11Y==='1') {
  let scan=new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']);
  scan=scan.include('[data-slot="mobile-navigation"]');
  if(name==='account') scan=scan.include('main');
  const result=await scan.analyze();
  report.accessibility.push({name,width,theme,violations:result.violations});
 }
 report.pages.push({path,name,width,theme,overflow});
 await page.screenshot({path:`${output}/${name}-${width}-${theme}.png`,fullPage:false});
 console.log(`${name} ${width} ${theme}: width ${overflow.scroll}/${width}`);
}
try {
 const only=process.env.MOBILE_VISUAL_PAGES?.split(',');
 const widths=(process.env.MOBILE_VISUAL_WIDTHS??'320,360,390,1440').split(',').map(Number);
 for(const width of widths) for(const theme of ['light','dark']) {
  const {context,page}=await scene(width,theme);
  for(const [path,name] of [['/','home'],['/moments','moments'],['/notifications','notifications'],['/messages','messages'],['/account','account'],['/me','settings'],['/bookmarks','bookmarks'],['/bookmarks?type=posts','post-bookmarks'],['/search','search'],['/threads/create','thread-create'],['/threads/visual-thread-0','thread-detail'],['/threads/visual-draft/edit','thread-edit'],['/messages/visual-conversation','conversation'],['/moments/create','moment-create'],['/moments/visual-moment-0','moment-detail']]) { if(!only || only.includes(name)) await capture(page,path,name,width,theme); }
  if(width<768 && !only) {
   await page.goto(origin+'/threads/visual-thread-0');
   await page.getByRole('button',{name:'发表回复…',exact:true}).click();
   await page.getByRole('textbox',{name:'楼层正文',exact:true}).waitFor();
   await page.waitForTimeout(700);
   const dock=page.locator('[data-input-dock]');
   const rect=await dock.boundingBox();
   assert.ok(rect && rect.x>=0 && rect.x+rect.width<=width+1 && rect.y>=0 && rect.y+rect.height<=800, '回复区超出屏幕');
   await page.screenshot({path:`${output}/thread-reply-${width}-${theme}.png`});
   // 仅模拟可视视口高度缩小；不宣称覆盖真实 iOS/Android 软键盘。
   await page.setViewportSize({width,height:480});
   await page.waitForTimeout(300);
   const small=await dock.boundingBox();
   assert.ok(small && small.y>=0 && small.y+small.height<=480, '矮视口回复区不可达');
   await page.screenshot({path:`${output}/thread-reply-short-${width}-${theme}.png`});
   await page.setViewportSize({width,height:800});
   await page.goto(origin+'/'); await page.getByRole('navigation',{name:'移动主导航'}).getByRole('button',{name:'打开发布菜单'}).click();
   await page.screenshot({path:`${output}/publish-${width}-${theme}.png`});
   await page.keyboard.press('Escape');
   assert.equal(await page.getByRole('complementary',{name:'全局导航'}).isVisible(),false);
  }
  await context.close();
  if(only) continue;
  const guest=await scene(width,theme,false);
  await capture(guest.page,'/account','guest',width,theme);
  await capture(guest.page,'/login','login',width,theme);
  await guest.context.close();
 }
} finally { await writeFile(`${output}/${onlyReportName()}`,JSON.stringify(report,null,2)); await browser.close(); }
assert.equal(report.errors.length,0,JSON.stringify(report.errors));
assert.ok(report.pages.every(p=>p.overflow.scroll<=p.width), '存在横向溢出，见 report.json');

function onlyReportName() { return process.env.MOBILE_VISUAL_PAGES ? 'report-selected.json' : 'report.json'; }
assert.equal(report.unknown.length,0,JSON.stringify(report.unknown));
assert.ok(report.accessibility.every(p=>p.violations.length===0), '新增移动界面无障碍检查失败，见报告');
