import {waitForRuntime} from './readiness.ts';
import {test,expect} from '@playwright/test';

test('an invitation can be retried from the lobby after a rejected room request',async({page})=>{
  let attempts=0;
  await page.route('**/api/rooms',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    attempts++;
    if(attempts===1)await route.fulfill({status:503,json:{error:'serverFull'}});
    else await route.continue();
  });
  await page.goto('/');
  // Create game opens the lobby on this device; only inviting asks the server for a room.
  await page.getByRole('button',{name:'创建游戏',exact:true}).click();
  await expect(page.getByTestId('lobby')).toHaveAttribute('data-local','true');expect(attempts).toBe(0);
  await page.getByTestId('lobby-invite').click();
  await expect(page.getByTestId('invite-notice')).toContainText('服务器房间已满',{timeout:30000});
  await page.getByTestId('invite-retry').click();
  await expect(page.locator('.room-code')).toHaveText(/^[A-F0-9]{6}$/);
  await expect(page.getByTestId('invite-room-code')).toHaveValue(await page.locator('.room-code').innerText());
  expect(attempts).toBe(2);
});

test('two humans in isolated browser sessions join LAN, issue independent upgrades and reconnect',async({browser})=>{
  // Two independent software-rendered maps, three cold starts and a full reload.
  // Keep both real renderers active, at a representative desktop viewport.
  test.setTimeout(240000);
  const options={viewport:{width:960,height:640}};
  const hostContext=await browser.newContext(options),guestContext=await browser.newContext(options);
  const host=await hostContext.newPage(),guest=await guestContext.newPage();
  const errors:string[]=[];
  for(const page of [host,guest])page.on('pageerror',error=>errors.push(error.message));
  try{
    for(const page of [host,guest]){
      await page.goto('/');
      await page.getByRole('button',{name:'English',exact:true}).click();
    }
    await expect(host.locator('.menu-actions>button')).toHaveText([/Create game/,/Join game/,/Settings/,/Exit game/]);
    await host.getByRole('button',{name:'Create game',exact:true}).click();
    // Inviting opens the LAN room; the invitation shows its code.
    const [created]=await Promise.all([
      host.waitForResponse(r=>r.url().endsWith('/api/rooms')&&r.request().method()==='POST'),
      host.getByTestId('lobby-invite').click(),
    ]);
    expect(created.status(),await created.text()).toBe(201);
    await expect(host.locator('.room-code')).toHaveText(/^[A-F0-9]{6}$/);
    await expect(host.getByTestId('invite-room-code')).toHaveValue(await host.locator('.room-code').innerText());
    await host.keyboard.press('Escape');await expect(host.getByRole('dialog')).toHaveCount(0);
    const code=(await host.locator('.room-code').innerText()).trim();
    await host.getByTestId('room-settings').click();
    await host.getByTestId('room-deployment').click();
    await host.getByTestId('commander-name').fill('Host');
    await host.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(host.locator('.party-name strong')).toHaveText('Host');
    await expect(host.locator('.room-code')).toHaveText(code);
    await guest.getByTestId('join-game').click();await waitForRuntime(guest);
    await guest.getByTestId('edit-player-leader').click();
    await guest.getByTestId('choose-leader-vanguard').click();await guest.keyboard.press('Escape');
    await guest.getByTestId('edit-player-flag').click();
    await guest.getByLabel('Flag type',{exact:true}).selectOption('jp');await guest.keyboard.press('Escape');
    await guest.getByTestId('commander-name').fill('Guest');
    await host.getByTestId('room-settings').click();
    await host.getByTestId('lobby-ai-count').fill('4');
    await host.getByTestId('apply-lobby-ai').click();
    await expect(host.locator('.seat')).toHaveCount(5);
    await host.keyboard.press('Escape');
    // Alone, the host could still start (on this device); there is no human count to wait for.
    await expect(host.getByTestId('lobby-human-count')).toHaveCount(0);
    await expect(host.getByRole('button',{name:/Start match/})).toBeEnabled();
    // The guest picks the host's room from the list of open rooms.
    await guest.getByTestId(`join-room-${code}`).click();
    await expect(guest.getByTestId(`join-room-${code}`)).toContainText('Host');
    await guest.getByRole('button',{name:'Join room',exact:true}).click();
    await expect(host.locator('.party-stage')).toContainText('Guest');
    for(const page of [host,guest]){
      const guestSeat=page.locator('.party-member').filter({hasText:'Guest'});
      await expect(guestSeat.getByRole('img',{name:'Japan',exact:true})).toBeVisible();
      await expect(guestSeat).toHaveAttribute('data-leader','vanguard');
      await expect(guestSeat).toHaveAttribute('data-model-state','ready',{timeout:30000});
    }
    await expect(host.locator('.party-member')).toHaveCount(2);
    await expect(host.getByTestId('lobby-human-count')).toContainText('Humans online: 2');
    await expect(host.getByRole('button',{name:/Start match/})).toBeEnabled();
    // Reserved seats and AI never satisfy the online-human requirement.
    await guest.goto('about:blank');
    await expect(host.getByTestId('lobby-human-count')).toContainText('Humans online: 1');
    await expect(host.locator('.party-member').filter({hasText:'Guest'})).toContainText('Offline');
    await expect(host.getByRole('button',{name:/Start match/})).toBeDisabled();
    await guest.goto('/');await guest.getByRole('button',{name:/Rejoin LAN room/}).click();await waitForRuntime(guest);
    await expect(host.getByTestId('lobby-human-count')).toContainText('Humans online: 2');
    await host.getByRole('button',{name:/Start match/}).click();
    await expect(host.locator('.commander-player')).toContainText('Host');
    await expect(guest.locator('.commander-player')).toContainText('Guest');
    await expect(host.locator('.commander-player')).toHaveText('Host');
    await expect(guest.locator('.commander-player')).toHaveText('Guest');
    await expect(guest.getByTestId('province-owner-name')).toContainText('Guest');
    await expect(host.getByTestId('commander-portrait')).toHaveAttribute('data-leader','warden');
    await expect(guest.getByTestId('commander-portrait')).toHaveAttribute('data-leader','vanguard');
    await expect(guest.getByTestId('faction-identity').getByRole('img',{name:'Japan',exact:true})).toBeVisible();
    await expect(guest.getByTestId('faction-identity')).toHaveAttribute('data-actor','1');
    await expect(guest.getByTestId('country-flag')).toHaveCount(0);
    await guest.getByTestId('open-settings').click();
    await expect(guest.getByTestId('settings-save')).toBeDisabled();
    const tick=Number(await guest.getByTestId('game-clock').getAttribute('data-tick'));
    await expect.poll(async()=>Number(await guest.getByTestId('game-clock').getAttribute('data-tick'))).toBeGreaterThan(tick);
    await guest.getByTestId('settings-resume').click();
    await guest.getByTestId('open-upgrades').click();
    await guest.getByTestId('upgrade-infantry-attack').click();
    await expect(guest.locator('.upgrade-card').first()).toContainText('1/8');
    await host.getByTestId('open-upgrades').click();
    await expect(host.locator('.upgrade-card').first()).not.toContainText('1/8');
    // The docked military window keeps the map live; a modal (settings) covers it and lets rendering sleep.
    await expect(host.locator('.world canvas')).toHaveAttribute('data-input-context','game');
    await host.getByTestId('open-settings').click();
    await expect(host.locator('.world canvas')).toHaveAttribute('data-render-paused','true');
    const hostTick=Number(await host.getByTestId('game-clock').getAttribute('data-tick'));
    await guest.reload();
    // Both sessions retain real WebGL maps. Allow a bounded cold-start budget
    // for the guest's geometry and worker setup on shared CI hardware.
    // Give only this dual-renderer reload extra time, then assert game re-entry.
    await guest.getByRole('button',{name:/Rejoin LAN room/}).click();await waitForRuntime(guest,60000);
    await expect(guest.locator('.app')).toHaveClass(/is-game/,{timeout:30000});
    await expect(guest.locator('.commander-player')).toContainText('Guest');
    await expect(host.locator('.commander-player')).toHaveText('Host');
    await expect(guest.locator('.commander-player')).toHaveText('Guest');
    await expect(guest.getByTestId('commander-portrait')).toHaveAttribute('data-leader','vanguard');
    await expect(guest.getByTestId('faction-identity').getByRole('img',{name:'Japan',exact:true})).toBeVisible();
    await guest.getByTestId('open-upgrades').click();
    await expect(guest.locator('.upgrade-card').first()).toContainText('1/8');
    // Covered rendering sleeps, but the host simulation and both connections live.
    // Async artwork may request one final frame. Verify steady sleep once it
    // settles rather than requiring all late assets to have loaded beforehand.
    await expect.poll(async()=>{
      const before=await host.locator('.world canvas').getAttribute('data-render-revision');
      await host.waitForTimeout(500);
      return await host.locator('.world canvas').getAttribute('data-render-revision')===before;
    }).toBe(true);
    const hostFrame=await host.locator('.world canvas').getAttribute('data-render-revision');
    await expect.poll(async()=>Number(await host.getByTestId('game-clock').getAttribute('data-tick'))).toBeGreaterThan(hostTick);
    await host.keyboard.press('Escape');await expect(host.locator('.world canvas')).toHaveAttribute('data-render-paused','false');
    await expect.poll(async()=>Number(await host.locator('.world canvas').getAttribute('data-render-revision'))).toBeGreaterThan(Number(hostFrame));
    expect(errors).toEqual([]);
  }finally{
    // Preserve the original assertion error if a timed-out browser is already closed.
    await Promise.allSettled([hostContext.close(),guestContext.close()]);
  }
});
