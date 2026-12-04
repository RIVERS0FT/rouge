import type {Page} from '@playwright/test';

/** Create game opens the lobby on this device. Its deployment window (Campaign settings, then
 * Deployment) is the campaign setup with the start button. */
export async function openSoloSetup(page:Page,tap=false){
 for(const id of ['single-player','room-settings','room-deployment'])await (tap?page.getByTestId(id).tap():page.getByTestId(id).click());
}

/** Closing the deployment returns to the lobby: switch the language in the lobby's settings and
 * reopen the deployment from there. */
export async function redeployIn(page:Page,language:'English'|'简体中文'){
 await page.getByTestId('room-settings').click();
 await page.getByTestId('lobby').getByRole('button',{name:language,exact:true}).click();
 await page.getByTestId('room-deployment').click();
}

/** Campaign archives are chosen in the lobby, which Create game opens. */
export async function openArchives(page:Page,tap=false){
 for(const id of ['single-player','open-saves'])await (tap?page.getByTestId(id).tap():page.getByTestId(id).click());
}
