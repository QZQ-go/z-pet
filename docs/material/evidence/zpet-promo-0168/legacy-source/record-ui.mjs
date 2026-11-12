#!/usr/bin/env node
/**
 * Z-Pet UI 录制脚本
 * 使用 Playwright 自动驱动应用并录屏
 */

import { chromium } from 'playwright';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';

const execAsync = promisify(exec);

const RECORDINGS_DIR = './recordings';
const APP_URL = 'http://127.0.0.1:1421';  // 从 dev:pet:agent 获取

// 录制场景定义
const SCENARIOS = [
  {
    name: '1-pet-expressions',
    duration: 12000,  // 12s
    description: '桌宠表情和动作',
    actions: async (page) => {
      // 等待桌宠加载
      await page.waitForTimeout(2000);

      // 观察桌宠自然动作
      console.log('📹 录制：观察桌宠待机动作...');
      await page.waitForTimeout(5000);

      // 触发一些交互（如果有快捷键）
      // TODO: 实际触发方式取决于应用实现
      await page.waitForTimeout(5000);
    }
  },
  {
    name: '2-ai-chat',
    duration: 15000,  // 15s
    description: 'AI对话和知识库',
    actions: async (page) => {
      // 打开聊天窗口
      console.log('📹 录制：打开聊天窗口...');
      // TODO: 触发聊天窗口（快捷键或点击）

      await page.waitForTimeout(2000);

      // 输入消息
      console.log('📹 录制：输入测试消息...');
      // TODO: 定位输入框并输入
      // await page.locator('input[type="text"], textarea').first().fill('你好，介绍一下自己吧');
      // await page.keyboard.press('Enter');

      await page.waitForTimeout(10000);
    }
  },
  {
    name: '3-quick-invoke',
    duration: 12000,  // 12s
    description: '快速唤起和交互',
    actions: async (page) => {
      console.log('📹 录制：快捷键唤起...');
      // TODO: 测试快捷键

      await page.waitForTimeout(4000);

      console.log('📹 录制：拖动桌宠...');
      // TODO: 模拟拖动

      await page.waitForTimeout(4000);

      console.log('📹 录制：点击交互...');
      await page.waitForTimeout(4000);
    }
  },
  {
    name: '4-customize',
    duration: 15000,  // 15s
    description: '切换桌宠角色',
    actions: async (page) => {
      console.log('📹 录制：打开桌宠选择器...');
      // TODO: 打开角色切换 UI

      await page.waitForTimeout(3000);

      console.log('📹 录制：切换到甘雨...');
      // TODO: 点击甘雨
      await page.waitForTimeout(4000);

      console.log('📹 录制：切换到香奈美...');
      await page.waitForTimeout(4000);

      console.log('📹 录制：切换到鲸鱼娘...');
      await page.waitForTimeout(4000);
    }
  }
];

async function ensureDir(dir) {
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch (e) {
    // ignore
  }
}

async function recordScenario(scenario) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`🎬 开始录制: ${scenario.name} - ${scenario.description}`);
  console.log(`⏱️  时长: ${scenario.duration / 1000}s`);
  console.log(`${'='.repeat(60)}\n`);

  const browser = await chromium.launch({
    headless: false,  // 显示浏览器以便观察
    args: ['--window-size=1920,1080']
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: {
      dir: RECORDINGS_DIR,
      size: { width: 1920, height: 1080 }
    }
  });

  const page = await context.newPage();

  try {
    // 导航到应用
    console.log(`📍 打开: ${APP_URL}`);
    await page.goto(APP_URL, { waitUntil: 'networkidle' });

    // 执行场景动作
    await scenario.actions(page);

    // 保持录制直到时长结束
    const elapsed = scenario.duration;
    console.log(`⏳ 等待录制完成... ${elapsed / 1000}s`);

  } catch (error) {
    console.error(`❌ 录制失败:`, error);
  } finally {
    await context.close();
    await browser.close();

    // 移动视频文件到指定名称
    try {
      const videoDir = path.join(RECORDINGS_DIR);
      const files = await fs.readdir(videoDir);
      const videoFile = files.find(f => f.endsWith('.webm'));

      if (videoFile) {
        const oldPath = path.join(videoDir, videoFile);
        const newPath = path.join(videoDir, `${scenario.name}.webm`);
        await fs.rename(oldPath, newPath);
        console.log(`✅ 录制完成: ${newPath}`);
      }
    } catch (e) {
      console.error('❌ 重命名视频失败:', e);
    }
  }
}

async function main() {
  await ensureDir(RECORDINGS_DIR);

  console.log(`
╔════════════════════════════════════════════════════════════╗
║              Z-Pet UI 自动录制脚本                          ║
║                                                            ║
║  确保应用已在 ${APP_URL} 运行                    ║
║  将录制 ${SCENARIOS.length} 个场景到 ${RECORDINGS_DIR}/              ║
╚════════════════════════════════════════════════════════════╝
  `);

  // 逐个录制场景
  for (const scenario of SCENARIOS) {
    await recordScenario(scenario);

    // 场景间等待
    console.log('\n⏸️  等待 5 秒后开始下一个场景...\n');
    await new Promise(resolve => setTimeout(resolve, 5000));
  }

  console.log(`
╔════════════════════════════════════════════════════════════╗
║                  🎉 所有场景录制完成                        ║
║                                                            ║
║  下一步: 使用 onetake 的 record_footage.py 处理这些录屏    ║
╚════════════════════════════════════════════════════════════╝
  `);
}

main().catch(console.error);
