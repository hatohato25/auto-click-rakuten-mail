import { chromium } from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RakutenService } from '../../src/services/rakuten.js';

const LOGIN_URL = 'https://login.account.rakuten.com/sso/authorize';

// 楽天ログイン画面（SPA）のDOMを再現する。
// 画面切り替え後も前画面の「次へ」は非表示のままDOMに残る点が重要。
// クリックは exposeFunction 経由でNode側に記録し（遷移後も残る）、パスワード画面の送信ボタンのみ遷移させる。
const buildHtml = (initialScreen: 'userId' | 'password'): string => `<!doctype html>
<html><body>
<div id="userIdScreen" style="${initialScreen === 'userId' ? '' : 'display:none'}">
  <input id="user_id" name="username" type="text" />
  <div role="button" id="cta001" class="x h4k5-e2e-button__submit">次へ</div>
</div>
<div id="passwordScreen" style="${initialScreen === 'password' ? '' : 'display:none'}">
  <input id="password_current" name="password" type="password" />
  <div role="button" id="cta011" class="x h4k5-e2e-button__submit">パスワードでログイン</div>
  <div role="button" id="forgot">パスワードをお忘れの方</div>
  <div role="button" id="other">別の楽天IDでログイン</div>
</div>
<script>
    for (const el of document.querySelectorAll('[role=button]')) {
    el.addEventListener('click', () => {
      window.__recordClick(el.id);
      if (el.id === 'cta001') {
        document.getElementById('userIdScreen').style.display = 'none';
        document.getElementById('passwordScreen').style.display = '';
      }
      if (el.id === 'cta011') {
        window.location.href = 'https://www.rakuten.co.jp/';
      }
    });
  }
</script>
</body></html>`;

describe('RakutenService.login', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let service: RakutenService;
  let clicks: string[];

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser.close();
  });

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    clicks = [];
    service = new RakutenService();
    context = await browser.newContext();
    page = await context.newPage();
    await page.exposeFunction('__recordClick', (id: string) => {
      clicks.push(id);
    });
    // 実際の楽天サイトには接続せず、ローカルのHTMLで応答する
    await page.route('https://login.account.rakuten.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: buildHtml(route.request().url().includes('screen=password') ? 'password' : 'userId'),
      })
    );
    await page.route('https://www.rakuten.co.jp/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<html><body>top</body></html>' })
    );
  });

  afterEach(async () => {
    await context.close();
    vi.restoreAllMocks();
  });

  it('パスワード画面では「パスワードでログイン」だけが押され、非表示の「次へ」等は押されない', async () => {
    await page.goto(`${LOGIN_URL}?screen=password#/sign_in/password`);

    await service.login(page, 'dummy-user', 'dummy-pass');

    expect(clicks).toEqual(['cta011']);
    expect(new URL(page.url()).hostname).toBe('www.rakuten.co.jp');
  });

  it('ユーザーID画面では「次へ」が押され、続くパスワード画面で「パスワードでログイン」が押される', async () => {
    await page.goto(LOGIN_URL);

    await service.login(page, 'dummy-user', 'dummy-pass');

    expect(clicks).toEqual(['cta001', 'cta011']);
    expect(new URL(page.url()).hostname).toBe('www.rakuten.co.jp');
  });
});
