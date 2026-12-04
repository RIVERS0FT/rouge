import {openMapSearch} from './map-search.ts';
import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {openArchives} from './lobby.ts';

test('the region window and the neighbouring plaque each merge an adjacent own region in one click',async({page})=>{
 test.setTimeout(180000);
 const fixture=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','tests/create-territory-ui-fixture.mjs'],{encoding:'utf8',maxBuffer:16*1024*1024}));
 await page.addInitScript(({key,value})=>localStorage.setItem(key,value),fixture);
 await page.goto('/');await page.getByRole('button',{name:'English',exact:true}).click();await openArchives(page);
 await page.locator('.save-card').filter({hasText:'Territory UI fixture'}).getByRole('button',{name:'Load',exact:true}).click();
 await page.getByTestId('toggle-pause').click();
 await openMapSearch(page);await page.getByTestId('map-search').fill(fixture.selectedCode);await page.locator('.map-search-results button').first().click();
 const section=page.getByTestId('province-merge'),canvas=page.locator('.world canvas'),title=page.locator('#province-title');
 // One neighbouring region of yours: one button in the region window, one badge on that region's plaque.
 await expect(section).toContainText('Merge regions');
 await expect(section.getByTestId('merge-region')).toHaveCount(1);
 await expect(section.getByTestId('merge-all-regions')).toHaveCount(0);
 await expect(canvas).toHaveAttribute('data-merge-targets','1');
 // Plaques appear once the camera has closed in on the region.
 await expect(canvas).toHaveAttribute('data-settled','true',{timeout:60000});
 const badge=page.locator('.province-label[data-merge-target="true"] .province-plaque-merge');
 await expect(badge).toBeVisible({timeout:20000});
 const selected=await title.textContent(),revision=Number(await canvas.getAttribute('data-management-revision'));
 await badge.click();
 await expect.poll(async()=>Number(await canvas.getAttribute('data-management-revision'))).toBe(revision+1);
 await expect(page.locator('.toast')).toContainText('Merged into a strategic region · 2 regions');
 // The badge merges without selecting its region or starting a dispatch.
 await expect(title).toHaveText(selected!);
 await expect(page.locator('.province-label[data-dispatching="true"]')).toHaveCount(0);
 await expect(section).toContainText('Strategic region');await expect(section).toContainText('2 regions');
 await expect(section.getByTestId('strategic-members')).toContainText(', ');
 await expect(section.getByTestId('merge-region')).toHaveCount(0);
 await expect(canvas).toHaveAttribute('data-merge-targets','0');
 await expect(page.locator('.province-label[data-merged="true"]')).toHaveCount(1);
 // Split in the territory window, then merge again from the region window.
 await section.getByTestId('split-strategic-region').click();
 await page.getByTestId('territory-split-atom').first().check();await page.getByTestId('split-territory-group').click();
 await expect(page.getByTestId('territory-split-atom')).toHaveCount(1);
 await page.keyboard.press('Escape');
 await expect(page.locator('.province-label[data-merged="true"]')).toHaveCount(0);
 await expect(section.getByTestId('merge-region')).toHaveCount(1);
 await section.getByTestId('merge-region').click();
 await expect(section.getByTestId('strategic-members')).toBeVisible();
 await expect(page.locator('.province-label[data-merged="true"]')).toHaveCount(1);
});
