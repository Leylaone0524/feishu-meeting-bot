const axios = require("axios");
const fs = require("fs");
const schedule = require("node-schedule");

// === input params start
const appID = process.env.APP_ID; // app_id, required, 应用 ID
// 应用唯一标识，创建应用后获得。有关app_id 的详细介绍。请参考通用参数https://open.feishu.cn/document/ukTMukTMukTM/uYTM5UjL2ETO14iNxkTN/terminology。
const appSecret = process.env.APP_SECRET; // app_secret, required, 应用 secret
// 应用秘钥，创建应用后获得。有关 app_secret 的详细介绍，请参考https://open.feishu.cn/document/ukTMukTMukTM/uYTM5UjL2ETO14iNxkTN/terminology。
const chatID = process.env.CHAT_ID; // chat_id, required, 群 ID
// 以群 ID 来标识群聊。[了解更多：如何获取群 ID ](https://go.feishu.cn/s/64KYvl2N802)
const templateFileToken = process.env.TEMPLATE_FILE_TOKEN; // string, required, 模板文件 token
// 被复制的源文件的 token。了解如何获取文件 token，参考[文件概述](https://go.feishu.cn/s/6pmWNBA4804)。
const targetFolderToken = process.env.TARGET_FOLDER_TOKEN; // string, required, 目标文件夹 token
// 目标文件夹的 token。若传入根文件夹 token，表示复制的新文件将被创建在云空间根目录。了解如何获取文件夹 token，参考[文件夹概述](https://go.feishu.cn/s/6pmWNBA4404)
// === input params end

// 主持人索引文件路径
const INDEX_FILE = "./host_index.json";

// 把错误信息和排查建议打印出来，方便排查
function axiosErrorLog(response) {
  const data = response?.data;
  if (data?.error) {
    console.error("Error:", data);
  }
}

// 获取 tenant_access_token
async function getTenantAccessToken(appID, appSecret) {
  const url =
    "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";

  const payload = {
    app_id: appID,
    app_secret: appSecret,
  };

  try {
    const response = await axios.post(url, payload, {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });

    const result = response.data;
    if (result.code !== 0) {
      console.error("Error:", result);
      throw new Error(`failed to get tenant_access_token: ${result.msg}`);
    }
    return result.tenant_access_token;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error getting tenant_access_token: ${error.message}`);
  }
}

// 加载主持人索引
function loadHostIndex() {
  try {
    const data = fs.readFileSync(INDEX_FILE, "utf8");
    return JSON.parse(data).index || 0;
  } catch (error) {
    console.log("未找到主持人索引文件，使用默认索引 0");
    return 0;
  }
}

// 保存主持人索引
function saveHostIndex(index) {
  fs.writeFileSync(
    INDEX_FILE,
    JSON.stringify({ index, last_updated: new Date().toISOString() }),
    "utf8"
  );
}

// 获取群成员列表
async function getChatMembers(tenantAccessToken, chatID) {
  let hasMore = true;
  let pageToken = "";
  let members = [];

  while (hasMore) {
    const url = `https://open.feishu.cn/open-apis/im/v1/chats/${encodeURIComponent(
      chatID
    )}/members?member_id_type=open_id&page_size=100${
      pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ""
    }`;

    const headers = {
      Authorization: `Bearer ${tenantAccessToken}`,
      "Content-Type": "application/json; charset=utf-8",
    };

    console.log("GET:", url);

    try {
      const response = await axios.get(url, { headers });
      const result = response.data;

      if (result.code !== 0) {
        const error = new Error(`failed to get chat members: ${result.msg}`);
        error.response = response;
        axiosErrorLog(error.response);
        throw error;
      }

      console.log("获取群成员成功，数量:", result.data.items.length);
      members = members.concat(result.data.items);
      hasMore = result.data.has_more;
      pageToken = result.data.page_token;
    } catch (error) {
      axiosErrorLog(error.response);
      throw new Error(`Error getting chat members: ${error.message}`);
    }
  }

  console.log("所有群成员获取完成，总数:", members.length);
  return members;
}

// 复制文件
async function copyFile(tenantAccessToken, fileToken, fileName, folderToken) {
  const url = `https://open.feishu.cn/open-apis/drive/v1/files/${encodeURIComponent(
    fileToken
  )}/copy`;

  const payload = {
    name: fileName,
    type: "docx",
    folder_token: folderToken,
  };

  const headers = {
    Authorization: `Bearer ${tenantAccessToken}`,
    "Content-Type": "application/json; charset=utf-8",
  };

  console.log("POST:", url);

  try {
    const response = await axios.post(url, payload, { headers });
    const result = response.data;

    if (result.code !== 0) {
      const error = new Error(`failed to copy file: ${result.msg}`);
      error.response = response;
      axiosErrorLog(error.response);
      throw error;
    }

    console.log("文件复制成功:", result.data.file);
    return result.data.file;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error copying file: ${error.message}`);
  }
}

// 发送消息
async function sendMessage(tenantAccessToken, receiveID, content) {
  const url =
    "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id";

  const payload = {
    receive_id: receiveID,
    msg_type: "text",
    content: JSON.stringify({ text: content }),
  };

  const headers = {
    Authorization: `Bearer ${tenantAccessToken}`,
    "Content-Type": "application/json; charset=utf-8",
  };

  console.log("POST:", url);

  try {
    const response = await axios.post(url, payload, { headers });
    const result = response.data;

    if (result.code !== 0) {
      const error = new Error(`failed to send message: ${result.msg}`);
      error.response = response;
      axiosErrorLog(error.response);
      throw error;
    }

    console.log("消息发送成功:", result.data);
    return result.data;
  } catch (error) {
    axiosErrorLog(error.response);
    throw new Error(`Error sending message: ${error.message}`);
  }
}

// 执行周会提醒任务
async function executeWeeklyMeetingTask() {
  try {
    console.log("=== 开始执行周会提醒任务 ===");

    // 获取 tenant_access_token
    const tenantAccessToken = await getTenantAccessToken(appID, appSecret);

    // 获取群成员列表
    const members = await getChatMembers(tenantAccessToken, chatID);

    if (members.length === 0) {
      throw new Error("群成员列表为空");
    }

    // 加载当前主持人索引
    let currentHostIndex = loadHostIndex();

    // 轮换主持人
    if (currentHostIndex >= members.length) {
      currentHostIndex = 0;
    }

    const host = members[currentHostIndex];
    currentHostIndex++;
    saveHostIndex(currentHostIndex);

    console.log(`本周主持人: ${host.name} (${host.member_id})`);

    // 生成周会文档名称
    const now = new Date();
    const year = now.getFullYear();
    const weekNumber = getWeekNumber(now);
    const docName = `周会纪要_${year}年第${weekNumber}周`;

    // 复制周会模板文档
    const newDoc = await copyFile(
      tenantAccessToken,
      templateFileToken,
      docName,
      targetFolderToken
    );

    // 发送提醒消息
    const messageContent = `<at user_id="${host.member_id}">${host.name}</at> 周会提醒：本周周会将于周四举行，请提前准备会议内容并更新文档\n文档链接: ${newDoc.url}`;
    
    await sendMessage(tenantAccessToken, chatID, messageContent);

    console.log("=== 周会提醒任务执行完成 ===");
  } catch (error) {
    console.error("ERROR: 周会提醒任务执行失败:", error.message);
  }
}

// 获取当前周数
function getWeekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

// 设置定时任务：每周三上午9:00执行
schedule.scheduleJob("0 9 * * 3", async () => {
  console.log("=== 定时任务触发：周三周会提醒 ===");
  await executeWeeklyMeetingTask();
});

console.log("已设置每周三上午9:00自动执行周会提醒任务");

// 立即执行一次（用于测试）
// executeWeeklyMeetingTask();