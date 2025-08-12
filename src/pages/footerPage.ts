// import { Page, expect } from '@playwright/test';


// export class FooterPage {
//   constructor(private page: Page) {}

//   // click footer link.
// async clickHeader(headerText: string) {
//   const headerLocator = this.page.locator(`//div[@class="menu-main-container"]//a[normalize-space()='${headerText}']`);

//   await expect(headerLocator).toBeVisible({ timeout: 5000 });
//   await headerLocator.click();
//   await this.page.waitForLoadState('networkidle');
// }

//   async validateURL(expectedSlug: string) {
//     console.log("Validating URL for slug:", expectedSlug);
//     await this.page.waitForLoadState('networkidle');
//     const currentURL = this.page.url();
//     console.log("Current URL:", currentURL);
//     console.log("Expected Slug:", expectedSlug);
//     expect(currentURL).toContain(expectedSlug);
//   }

//   async goToHome() {
//     await this.page.goto('https://www.rtctek.com');
//   }
// }


import { Page } from '@playwright/test';
import { LocatorHealer } from 'utils/locatorHealer';

export class FooterPage {
  private healer: LocatorHealer;

  constructor(private page: Page) {
    this.healer = new LocatorHealer(page);
  }

  async goToHome() {
    await this.page.goto('https://www.rtctek.com');
    await this.page.waitForLoadState('networkidle');
  }

  async clickHeader(headerText: string) {
    const locator = `//div[@class="menu-main-container"]//a[normalize-space()='${headerText}']`;

    try {
      const element = this.page.locator(locator);
      await element.click();
    } catch {
      console.log('Locator failed, attempting healing...');
      const healedLocator = await this.healer.healLocator(locator);
      await this.page.locator(healedLocator).click();
    }
  }

  async validateURL(expectedSlug: string) {
    await this.page.waitForLoadState('networkidle');
    const currentURL = this.page.url();
    if (!currentURL.includes(expectedSlug)) {
      throw new Error(`URL validation failed. Expected slug: ${expectedSlug}, Actual URL: ${currentURL}`);
    }
  }
}
