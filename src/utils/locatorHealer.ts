import { Page, Frame, ElementHandle } from '@playwright/test';
import { getLocatorFromAI } from './langchainHelper';

export interface LocatorContext {
  page: Page;
  frame?: Frame;
  failedLocator: string;
  iframeSelector?: string;
  iframeOuterHTML?: string;
  isInsideIframe: boolean;
  shadowHostSelector?: string;
  shadowHostOuterHTML?: string;
  isInsideShadowDOM: boolean;
  elementSnippetHTML?: string;
  pageURL: string;
  pageTitle: string;
}

export class LocatorHealer {
  private maxRetries = 3;

  constructor(private page: Page) {}

  async healLocator(failedLocator: string): Promise<string> {
    let attempt = 0;

    // Initialize context with current page info
    let context: LocatorContext = {
      page: this.page,
      failedLocator,
      isInsideIframe: false,
      isInsideShadowDOM: false,
      pageURL: this.page.url(),
      pageTitle: await this.page.title(),
    };

    while (attempt < this.maxRetries) {
      attempt++;

      // Detect iframe/shadow DOM context
      context = await this.detectContext(context);

      // Extract relevant HTML snippets for prompt
      await this.extractSnippets(context);

      // Build AI prompt with all context info
      const prompt = this.buildPrompt(context);

      // Call AI model to get new locator suggestion
      const aiLocator = await getLocatorFromAI(prompt);

      if (!aiLocator || aiLocator.toLowerCase().includes('locator not found')) {
        console.log(`[Attempt ${attempt}] AI did not find a valid locator.`);
        continue;
      }

      // Validate the new locator in the proper context
      const isValid = await this.testLocator(aiLocator, context);

      if (isValid) {
        console.log(`[Attempt ${attempt}] Locator healed: ${aiLocator}`);
        return aiLocator;
      } else {
        console.log(`[Attempt ${attempt}] AI suggested locator failed: ${aiLocator}`);
      }
    }

    throw new Error(`Locator healing failed after ${this.maxRetries} attempts.`);
  }

  private async detectContext(context: LocatorContext): Promise<LocatorContext> {
    const frames = this.page.frames();
    for (const frame of frames) {
      if (frame === this.page.mainFrame()) continue;

      try {
        const count = await frame.locator(context.failedLocator).count();
        if (count > 0) {
          context.isInsideIframe = true;
          context.frame = frame;

          const iframeElement = await frame.frameElement();

          if (!iframeElement) {
            throw new Error('Iframe element not found for the frame');
          }

          context.iframeSelector = await this.getUniqueSelector(iframeElement as ElementHandle<Element>);
          context.iframeOuterHTML = await iframeElement.evaluate((el: Element) => el.outerHTML);

          // Check shadow DOM inside iframe/frame context
          const shadowHost = await this.detectShadowHost(frame, context.failedLocator);
          if (shadowHost) {
            context.isInsideShadowDOM = true;
            context.shadowHostSelector = await this.getUniqueSelector(shadowHost);
            context.shadowHostOuterHTML = await shadowHost.evaluate((el: Element) => el.outerHTML);
          }

          break;
        }
      } catch (err) {
        console.warn("Error detecting iframe context:", err);
      }
    }

    // If not inside iframe, check shadow DOM on main page
    if (!context.isInsideIframe) {
      try {
        const shadowHost = await this.detectShadowHost(this.page, context.failedLocator);
        if (shadowHost) {
          context.isInsideShadowDOM = true;
          context.shadowHostSelector = await this.getUniqueSelector(shadowHost);
          context.shadowHostOuterHTML = await shadowHost.evaluate((el: Element) => el.outerHTML);
        }
      } catch (err) {
        console.warn("Error detecting shadow DOM context:", err);
      }
    }

    return context;
  }

  private async extractSnippets(context: LocatorContext): Promise<void> {
    try {
      let elementHandle: ElementHandle<SVGElement | HTMLElement> | null = null;

      if (context.isInsideIframe && context.frame) {
        elementHandle = await context.frame.locator(context.failedLocator).elementHandle();
      } else {
        elementHandle = await context.page.locator(context.failedLocator).elementHandle();
      }

      if (elementHandle) {
        context.elementSnippetHTML = await elementHandle.evaluate((el: Element) => el.outerHTML);
      } else {
        context.elementSnippetHTML = context.iframeOuterHTML || (await context.page.locator('body').evaluate(el => el.outerHTML));
      }
    } catch {
      context.elementSnippetHTML = await context.page.locator('body').evaluate(el => el.outerHTML);
    }
  }

  private buildPrompt(context: LocatorContext): string {
    let prompt = `Page URL: ${context.pageURL}\nPage Title: ${context.pageTitle}\n\n`;
    prompt += `Failed Locator: ${context.failedLocator}\n\n`;

    if (context.isInsideIframe) {
      prompt += `Element is inside an iframe.\nIframe HTML snippet:\n${context.iframeOuterHTML}\n\n`;
    }

    if (context.isInsideShadowDOM) {
      prompt += `Element is inside a Shadow DOM.\nShadow Host HTML snippet:\n${context.shadowHostOuterHTML}\n\n`;
    }

    prompt += `Element HTML snippet:\n${context.elementSnippetHTML}\n\n`;
    prompt += `Please provide a Playwright locator that correctly finds the element considering iframe and shadow DOM if applicable. If no valid locator is possible, reply "Locator not found".`;

    return prompt;
  }

  private async testLocator(locator: string, context: LocatorContext): Promise<boolean> {
    try {
      let handle: ElementHandle<SVGElement | HTMLElement> | null = null;

      if (context.isInsideIframe && context.frame) {
        handle = await context.frame.locator(locator).elementHandle();
      } else {
        handle = await context.page.locator(locator).elementHandle();
      }

      return handle !== null;
    } catch {
      return false;
    }
  }

  private async getUniqueSelector(elementHandle: ElementHandle<Element>): Promise<string> {
    return await elementHandle.evaluate((el: Element) => {
      function getSelector(e: Element): string {
        if (e.id) return `#${e.id}`;
        if (e.className && typeof e.className === 'string') {
          const classes = e.className.trim().split(/\s+/).join('.');
          if (classes) return `${e.tagName.toLowerCase()}.${classes}`;
        }
        return e.tagName.toLowerCase();
      }

      function getPath(element: Element): string {
        if (!element.parentElement) return getSelector(element);
        return getPath(element.parentElement) + ' > ' + getSelector(element);
      }

      return getPath(el);
    });
  }

  private async detectShadowHost(frameOrPage: Page | Frame, failedLocator: string): Promise<ElementHandle<Element> | null> {
    try {
      const elementHandle = await frameOrPage.locator(failedLocator).elementHandle();
      if (!elementHandle) return null;

      const shadowHostHandle = await elementHandle.evaluateHandle((el: Element) => {
        let parent = el.parentElement;
        while (parent) {
          if ((parent as any).shadowRoot) return parent;
          parent = parent.parentElement;
        }
        return null;
      });

      return shadowHostHandle.asElement();
    } catch {
      return null;
    }
  }
}
