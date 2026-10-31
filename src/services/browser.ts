import { type Browser, type BrowserContext, type Page, chromium } from 'playwright';
import type { BrowserOptions } from '../types/index.js';
import fs from 'node:fs';

/**
 * ブラウザ操作を管理するサービスクラス
 * Playwrightを使用したブラウザ操作を抽象化
 */
export class BrowserService {
  /**
   * ブラウザを起動する
   * @param options - ブラウザオプション（headless、slowMo等）
   * @returns ブラウザインスタンス
   */
  async launch(options?: BrowserOptions): Promise<Browser> {
    try {
      const browser = await chromium.launch({
        headless: options?.headless ?? true,
        slowMo: options?.slowMo,
        // bot検出を回避するための引数
        args: [
          '--disable-blink-features=AutomationControlled', // 自動化検出を無効化
          '--disable-dev-shm-usage',
          '--disable-setuid-sandbox',
          '--no-sandbox',
          '--disable-web-security',
          '--disable-features=IsolateOrigins,site-per-process',
          '--disable-site-isolation-trials',
        ],
      });
      return browser;
    } catch (error) {
      throw new Error(
        `ブラウザの起動に失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * 新しいページ（タブ）を作成する
   * @param browser - ブラウザインスタンス
   * @param storageStatePath - 認証状態ファイルのパス（オプション）
   * @returns ページインスタンスとコンテキスト
   */
  async newPage(
    browser: Browser,
    storageStatePath?: string
  ): Promise<{ page: Page; context: BrowserContext }> {
    try {
      // storageStateが存在する場合は読み込む
      const contextOptions: Parameters<typeof browser.newContext>[0] = {
        // ユーザーエージェントを設定（botと判定されにくくする）
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        viewport: { width: 1280, height: 720 },
        // 実行環境（GitHub Actionsはen-US）によって楽天・Gmailの表示言語が変わり、
        // 「次へ」等の文言に依存するセレクタが失敗するため日本語に固定する
        locale: 'ja-JP',
        timezoneId: 'Asia/Tokyo',
        // Javascriptが有効化されていることを保証
        javaScriptEnabled: true,
      };

      // storageStateファイルが存在する場合は読み込む
      if (storageStatePath && fs.existsSync(storageStatePath)) {
        console.log(`認証状態ファイルを読み込んでいます: ${storageStatePath}`);
        contextOptions.storageState = storageStatePath;
      }

      const context = await browser.newContext(contextOptions);

      const page = await context.newPage();

      // navigator.webdriverプロパティを削除してbot検出を回避
      // これはGoogleがPlaywrightを検出する主な方法の1つ
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', {
          get: () => undefined,
        });
      });

      return { page, context };
    } catch (error) {
      throw new Error(
        `新しいページの作成に失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * 認証状態をファイルに保存する
   * @param context - ブラウザコンテキスト
   * @param storageStatePath - 保存先ファイルパス
   */
  async saveStorageState(context: BrowserContext, storageStatePath: string): Promise<void> {
    try {
      console.log(`認証状態を保存しています: ${storageStatePath}`);
      await context.storageState({ path: storageStatePath });
      console.log('認証状態の保存が完了しました');
    } catch (error) {
      throw new Error(
        `認証状態の保存に失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * 指定されたURLにページを遷移させる
   * @param page - ページインスタンス
   * @param url - 遷移先URL
   * @param timeout - タイムアウト時間（ミリ秒）
   */
  async goto(page: Page, url: string, timeout = 30000): Promise<void> {
    try {
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout,
      });
    } catch (error) {
      throw new Error(
        `URL「${url}」への遷移に失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * ブラウザを終了する
   * @param browser - ブラウザインスタンス
   */
  async close(browser: Browser): Promise<void> {
    try {
      await browser.close();
    } catch (error) {
      throw new Error(
        `ブラウザの終了に失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}
