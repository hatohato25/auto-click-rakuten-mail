import type { Page } from 'playwright';

// 楽天のログイン画面（SPA）のホスト名
const LOGIN_HOSTNAME = 'login.account.rakuten.com';
// 入力欄・ボタンの表示待ち。SPA内の画面切り替えやCI環境の遅さを考慮して長めに取る
const ELEMENT_TIMEOUT_MS = 10000;
// 送信ボタンの検出条件。文言は画面ごとに変わるためクラスを主とし、文言は完全一致のみ
const SUBMIT_BUTTON_CLASS_SELECTOR = '.h4k5-e2e-button__submit';
const SUBMIT_BUTTON_NAME_PATTERN = /^(次へ|Next|パスワードでログイン)$/;
// ログインボタン押下後、元のページへリダイレクトされるまでの待ち時間
const LOGIN_REDIRECT_TIMEOUT_MS = 20000;

/**
 * 楽天サイトへのログイン処理を管理するサービスクラス
 */
export class RakutenService {
  private isLoggedIn = false; // ログイン済みフラグ（初回のみログイン）

  /**
   * 楽天へのログインが必要かチェック
   * @param page - ページインスタンス
   * @returns ログインが必要な場合true
   */
  async isLoginRequired(page: Page): Promise<boolean> {
    try {
      // すでにログイン済みの場合はスキップ
      if (this.isLoggedIn) {
        return false;
      }

      // URLに 'login' が含まれているかチェック
      const url = page.url();

      if (url.includes('/login') || url.includes('/myrakuten/login')) {
        console.log('楽天ログインページが検出されました');
        return true;
      }

      // ログインフォームが存在するかチェック
      const loginFormSelectors = [
        '#user_id', // ユーザーID入力フィールド（login.account.rakuten.com）
        'input[name="u"]', // ユーザーID入力フィールド（旧ログイン画面）
        'input[type="text"][placeholder*="ユーザID"]',
        'input[type="text"][placeholder*="User ID"]',
      ];

      for (const selector of loginFormSelectors) {
        const element = await page.$(selector);
        if (element) {
          console.log('楽天ログインフォームが検出されました');
          return true;
        }
      }

      return false;
    } catch (error) {
      console.error('ログイン要否チェックでエラーが発生しました:', error);
      return false;
    }
  }

  /**
   * 楽天にログイン
   * @param page - ページインスタンス
   * @param userId - 楽天ユーザーID
   * @param password - 楽天パスワード
   */
  async login(page: Page, userId: string, password: string): Promise<void> {
    try {
      console.log('楽天にログインしています...');

      // ページが完全に読み込まれるまで待機
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(500); // 待機時間を延長してページ要素の読み込みを確実にする

      // ========================================
      // 現在の画面を判定（ユーザーID入力画面 or パスワード入力画面）
      // ========================================
      const currentUrl = page.url();

      // 先頭ほど優先（現行の login.account.rakuten.com → 旧ログイン画面の順）
      const passwordSelector = [
        '#password_current',
        'input[name="password"]',
        'input[name="p"]',
        '#loginInner_p',
        'input[type="password"]',
      ].join(', ');

      // パスワード入力フィールドが既に表示されているか確認
      // 既にユーザーIDが入力済みの場合、パスワード入力画面から開始される
      let isPasswordScreen = false;

      // 1. まずURLで判定（最優先）
      // URL末尾に '#/sign_in/password' または '/password' が含まれる場合はパスワード画面
      if (currentUrl.includes('#/sign_in/password') || currentUrl.includes('/password')) {
        isPasswordScreen = true;
      } else {
        // 2. URLで判定できない場合はパスワード入力フィールドの存在で判定
        isPasswordScreen = await page
          .locator(passwordSelector)
          .filter({ visible: true })
          .first()
          .isVisible();
      }

      if (isPasswordScreen) {
        console.log('パスワード入力画面から開始（ユーザーID入力済み）');
      }

      // ========================================
      // ステップ1: ユーザーID入力（必要な場合のみ）
      // ========================================
      if (!isPasswordScreen) {
        console.log('[ステップ1] ユーザーID入力画面');

        const userIdSelector = [
          '#user_id',
          'input[name="username"]',
          'input[name="u"]',
          '#loginInner_u',
          'input[placeholder*="ユーザID"]',
          'input[placeholder*="User ID"]',
        ].join(', ');

        const userIdInput = page.locator(userIdSelector).filter({ visible: true }).first();
        try {
          await userIdInput.waitFor({ timeout: ELEMENT_TIMEOUT_MS, state: 'visible' });
        } catch {
          // デバッグ用：スクリーンショットを保存
          await page.screenshot({ path: 'rakuten-login-error-step1.png' });
          console.error(
            '  ✗ ログインページのスクリーンショットを保存しました: rakuten-login-error-step1.png'
          );
          console.error('  ✗ 現在のURL:', page.url());
          throw new Error('ユーザーID入力フィールドが見つかりませんでした');
        }
        console.log('  ✓ ユーザーID入力フィールドが見つかりました');

        console.log('  → ユーザーIDを入力しています...');
        await userIdInput.fill(userId);

        await this.clickSubmitButton(page);
        console.log('  → 次へボタンをクリックしました');
      } else {
        console.log('[ステップ1] スキップ（既にユーザーID入力済み）');
      }

      // ========================================
      // ステップ2: パスワード入力
      // ========================================
      console.log('[ステップ2] パスワード入力画面');

      // パスワード入力フィールドを探す（画面判定で使用したセレクタを再利用）
      // ユーザーID送信後の画面切り替え（SPA内の遷移）を待つため、タイムアウトは長めに取る
      const passwordInput = page.locator(passwordSelector).filter({ visible: true }).first();
      try {
        await passwordInput.waitFor({ timeout: ELEMENT_TIMEOUT_MS, state: 'visible' });
      } catch {
        await page.screenshot({ path: 'rakuten-login-error-step2.png' });
        console.error(
          '  ✗ パスワード画面のスクリーンショットを保存しました: rakuten-login-error-step2.png'
        );
        console.error('  ✗ 現在のURL:', page.url());
        throw new Error('パスワード入力フィールドが見つかりませんでした');
      }
      console.log('  ✓ パスワード入力フィールドが見つかりました');

      console.log('  → パスワードを入力しています...');
      await passwordInput.fill(password);

      // ログインボタン（パスワード画面の「パスワードでログイン」ボタン）をクリック
      await this.clickSubmitButton(page);
      console.log('  → ログインボタンをクリックしました');

      // ログイン後のページ遷移を待機
      // ログイン画面はSPAのため domcontentloaded では遷移完了を判定できない。
      // ログイン画面のドメインから離れるまで待ち、離れなければ verifyLogin で失敗として扱う
      console.log('  → ログイン処理のページ遷移を待機中...');
      try {
        await page.waitForURL((url) => url.hostname !== LOGIN_HOSTNAME, {
          timeout: LOGIN_REDIRECT_TIMEOUT_MS,
          waitUntil: 'domcontentloaded',
        });
      } catch {
        console.error('  ✗ ログイン後のページ遷移が確認できませんでした:', page.url());
      }

      // ログイン成功を確認
      const loginSuccess = await this.verifyLogin(page);
      if (loginSuccess) {
        this.isLoggedIn = true;
        console.log('✅ 楽天へのログインに成功しました');
      } else {
        await page.screenshot({ path: 'rakuten-login-error-verify.png' });
        console.error(
          '✗ ログイン検証失敗のスクリーンショットを保存しました: rakuten-login-error-verify.png'
        );
        throw new Error('ログインに失敗しました');
      }
    } catch (error) {
      throw new Error(
        `楽天へのログインに失敗しました: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * 表示中の送信ボタン（ユーザーID画面の「次へ」/ パスワード画面の「パスワードでログイン」）をクリック
   * 画面ごとに文言が変わるため、文言に依存しない送信ボタン用クラスを主に使い、
   * 完全一致の文言（次へ / Next / パスワードでログイン）の role=button を併用する。
   * 「パスワードをお忘れの方」「別の楽天IDでログイン」等を誤クリックしないよう部分一致は使わない。
   * パスワード画面ではユーザーID画面のボタンが非表示のままDOMに残るため、表示中のものに限定する
   * @param page - ページインスタンス
   */
  private async clickSubmitButton(page: Page): Promise<void> {
    const submitBtn = page
      .locator(SUBMIT_BUTTON_CLASS_SELECTOR)
      .or(page.getByRole('button', { name: SUBMIT_BUTTON_NAME_PATTERN }))
      .filter({ visible: true })
      .first();
    await submitBtn.waitFor({ timeout: ELEMENT_TIMEOUT_MS, state: 'visible' });
    console.log('  ✓ 送信ボタンが見つかりました');
    await submitBtn.click();
  }

  /**
   * ログイン状態を確認
   * @param page - ページインスタンス
   * @returns ログイン成功の場合true
   */
  async verifyLogin(page: Page): Promise<boolean> {
    try {
      // URLがログインページでないことを確認
      const url = page.url();
      if (url.includes('/login') || url.includes('/myrakuten/login')) {
        return false;
      }

      // ログインエラーメッセージが表示されていないか確認
      const errorSelectors = [
        'text=ユーザIDまたはパスワードが正しくありません',
        'text=User ID or password is incorrect',
        'div.error',
        'p.error',
      ];

      for (const selector of errorSelectors) {
        const errorElement = await page.$(selector);
        if (errorElement) {
          return false;
        }
      }

      // ログイン成功とみなす
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * ログイン済みフラグをリセット（テスト用）
   */
  resetLoginStatus(): void {
    this.isLoggedIn = false;
  }
}
