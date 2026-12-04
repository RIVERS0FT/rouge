import {test,expect,type Page} from '@playwright/test';
import {waitForRuntime} from './readiness.ts';

// A LAN server stands in through routed responses, so these run without one. The room stream
// sends one room event per connection; the client reconnects as it would after a dropped stream.
const roomEvent=(room:object)=>({status:200,contentType:'text/event-stream',body:`data: ${JSON.stringify({type:'room',room})}\n\n`});
const seat=(id:number,name:string,leader='warden')=>({id,connected:true,name,leader,loadout:['infantry']});
async function lanServer(page:Page){await page.route('**/api/health',route=>route.fulfill({json:{ok:true}}));}

test('Join game lists the open LAN rooms and joins the chosen one',async({page})=>{
 await lanServer(page);
 const first={code:'A1B2C3',host:'Host',leader:'vanguard',flag:{type:'preset',id:'fr'},humans:1,online:1,aiCount:2,capacity:600};
 const second={...first,code:'D4E5F6',host:'Second',leader:'steward',humans:2,online:2,aiCount:0};
 let rooms=[first,second],joined:{url:string;body:any}|null=null;
 await page.route('**/api/rooms',route=>route.request().method()==='GET'?route.fulfill({json:{rooms}}):route.fallback());
 await page.route('**/api/rooms/*/join',route=>{joined={url:route.request().url(),body:route.request().postDataJSON()};return route.fulfill({status:201,json:{code:'D4E5F6',token:'t'.repeat(48),actor:2}});});
 await page.route('**/api/rooms/D4E5F6/events',route=>route.fulfill(roomEvent({code:'D4E5F6',host:0,started:false,aiCount:0,capacity:600,minPlayers:2,onlineHumans:3,
  seats:[seat(0,'Second','steward'),seat(1,'Third'),seat(2,'Guest')]})));
 await page.goto('/');await waitForRuntime(page);
 await page.getByTestId('join-game').click();
 const list=page.getByTestId('room-list'),join=page.getByTestId('join-selected-room'),pick=page.getByTestId('join-room-D4E5F6');
 await expect(list).toHaveAttribute('data-status','ready');
 await expect(list.locator('.room-row')).toHaveCount(2);
 await expect(page.getByTestId('join-room-A1B2C3')).toContainText('Host');
 await expect(page.getByTestId('join-room-A1B2C3')).toContainText('1 名玩家 · 2 个电脑');
 await expect(page.getByTestId('join-room-A1B2C3').getByRole('img',{name:'法国',exact:true})).toBeVisible();
 await expect(join).toBeDisabled();
 await pick.click();await expect(pick).toHaveAttribute('aria-pressed','true');await expect(join).toBeEnabled();
 // A room that leaves the list (started, filled or closed) is no longer chosen.
 rooms=[first];await page.getByTestId('refresh-rooms').click();
 await expect(pick).toHaveCount(0);await expect(join).toBeDisabled();
 rooms=[first,second];await page.getByTestId('refresh-rooms').click();
 await pick.click();await page.getByTestId('commander-name').fill('Guest');
 await page.screenshot({path:'artifacts/join-room-list.png'});
 await join.click();
 await expect(page.getByTestId('lobby')).toHaveAttribute('data-local','false');
 expect(joined!.url).toContain('/api/rooms/D4E5F6/join');expect(joined!.body.setup.name).toBe('Guest');
 await expect(page.locator('.room-code')).toHaveText('D4E5F6');
 await expect(page.locator('.party-member')).toHaveCount(3);
 await expect(page.getByText('等待房主开始')).toBeVisible();
 // Only a host with nobody else in the lobby chooses an archived campaign.
 await expect(page.getByTestId('open-saves')).toHaveCount(0);
});

test('inviting turns the lobby into a LAN room with its settings, and alone it still starts here',async({page})=>{
 test.setTimeout(120000);
 await lanServer(page);
 let created:any=null;
 await page.route('**/api/rooms',route=>{
  if(route.request().method()!=='POST')return route.fulfill({json:{rooms:[]}});
  created=route.request().postDataJSON();return route.fulfill({status:201,json:{code:'ABC123',token:'t'.repeat(48),actor:0}});
 });
 await page.route('**/api/rooms/ABC123/events',route=>route.fulfill(roomEvent({code:'ABC123',host:0,started:false,aiCount:3,capacity:600,minPlayers:2,onlineHumans:1,seats:[seat(0,'Inviter')]})));
 await page.goto('/');await waitForRuntime(page);
 await page.getByTestId('single-player').click();
 await page.getByTestId('room-settings').click();
 await page.getByTestId('lobby-ai-count').fill('3');await page.getByTestId('apply-lobby-ai').click();
 await page.getByTestId('room-deployment').click();await page.getByTestId('commander-name').fill('Inviter');await page.keyboard.press('Escape');
 await expect(page.getByTestId('lobby')).toHaveAttribute('data-local','true');
 await expect(page.locator('.room-code')).toHaveCount(0);
 await page.getByTestId('lobby-invite').click();
 await expect(page.getByTestId('invite-room-code')).toHaveValue('ABC123');
 expect(created).toMatchObject({setup:{name:'Inviter'},aiCount:3});
 await expect(page.getByTestId('lobby')).toHaveAttribute('data-local','false');
 await page.screenshot({path:'artifacts/lobby-invite-room.png'});
 await page.keyboard.press('Escape');
 await expect(page.locator('.room-code')).toHaveText('ABC123');
 await expect(page.locator('.party-member .party-name')).toContainText('Inviter');
 // Nobody joined: no human count to wait for, archives stay in reach and starting runs the campaign here.
 await expect(page.getByTestId('lobby-human-count')).toHaveCount(0);
 await expect(page.getByTestId('open-saves')).toBeVisible();
 await page.getByTestId('lobby-start').click();
 await expect(page.locator('.app')).toHaveAttribute('data-local-ready','true',{timeout:60000});
 await expect(page.locator('.faction-bars>span')).toHaveCount(4);
 await expect(page.getByTestId('toggle-pause')).toBeVisible();
});

test('the host removes a guest from the nameplate or the player list, after confirming',async({page})=>{
 test.setTimeout(120000);
 await lanServer(page);
 let seats=[seat(0,'Inviter'),seat(1,'Guest','vanguard')],kicked:any=null;
 const room=()=>({code:'ABC123',host:0,started:false,aiCount:2,capacity:600,minPlayers:2,onlineHumans:seats.length,seats});
 await page.route('**/api/rooms',route=>route.request().method()==='POST'?route.fulfill({status:201,json:{code:'ABC123',token:'t'.repeat(48),actor:0}}):route.fulfill({json:{rooms:[]}}));
 await page.route('**/api/rooms/ABC123/events',route=>route.fulfill(roomEvent(room())));
 await page.route('**/api/rooms/ABC123/kick',route=>{kicked=route.request().postDataJSON();seats=seats.filter(s=>s.id!==kicked.seat);return route.fulfill({json:room()});});
 await page.goto('/');await waitForRuntime(page);
 await page.getByTestId('single-player').click();
 await page.getByTestId('lobby-invite').click();
 await expect(page.getByTestId('invite-room-code')).toHaveValue('ABC123');
 await page.keyboard.press('Escape');
 const plate=page.getByTestId('kick-seat-1');
 await expect(plate).toHaveAccessibleName('将「Guest」移出房间');
 // Only guests can be removed, never the host.
 await expect(page.getByTestId('kick-seat-0')).toHaveCount(0);
 // Declining the confirmation keeps the guest.
 page.once('dialog',dialog=>dialog.dismiss());
 await plate.click();
 await expect(page.locator('.party-member')).toHaveCount(2);expect(kicked).toBeNull();
 // The player list offers the same; confirming removes the guest.
 await page.getByTestId('room-settings').click();
 await expect(page.getByTestId('remove-seat-0')).toHaveCount(0);
 const messages:string[]=[];
 page.once('dialog',dialog=>{messages.push(dialog.message());void dialog.accept();});
 await page.getByTestId('remove-seat-1').click();
 await expect.poll(()=>kicked).toEqual({seat:1});
 expect(messages).toEqual(['将「Guest」移出房间？对方不能再加入本房间。']);
 await page.keyboard.press('Escape');
 await expect(page.locator('.party-member')).toHaveCount(1);
 await expect(page.getByTestId('kick-seat-1')).toHaveCount(0);
});

test('a removed guest returns to the menu and is told why',async({page})=>{
 await lanServer(page);
 await page.route('**/api/rooms',route=>route.request().method()==='GET'
  ?route.fulfill({json:{rooms:[{code:'D4E5F6',host:'Host',leader:'warden',humans:1,online:1,aiCount:0,capacity:600}]}}):route.fallback());
 await page.route('**/api/rooms/D4E5F6/join',route=>route.fulfill({status:201,json:{code:'D4E5F6',token:'g'.repeat(48),actor:1}}));
 await page.route('**/api/rooms/D4E5F6/events',route=>route.fulfill({status:200,contentType:'text/event-stream',
  body:`data: ${JSON.stringify({type:'seat',actor:1})}\n\ndata: ${JSON.stringify({type:'room',room:{code:'D4E5F6',host:0,started:false,aiCount:0,capacity:600,minPlayers:2,onlineHumans:2,seats:[seat(0,'Host'),seat(1,'Guest')]}})}\n\ndata: ${JSON.stringify({type:'kicked'})}\n\n`}));
 await page.goto('/');await waitForRuntime(page);
 await page.getByTestId('join-game').click();
 await page.getByTestId('join-room-D4E5F6').click();await page.getByTestId('join-selected-room').click();
 await expect(page.getByTestId('single-player')).toBeVisible();
 await expect(page.locator('.toast')).toContainText('你已被房主移出房间');
 await expect(page.getByTestId('resume-lan')).toHaveCount(0);
});
