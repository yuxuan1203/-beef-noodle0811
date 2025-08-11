import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import mysql from 'mysql2/promise';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import path from 'path';
import { fileURLToPath } from 'url';

// ES Module 中需要這樣取得 __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.use(cors({
    origin: '*'
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let pool;

async function connectToDatabase() {
    try {
        console.log('DB URL:', process.env.DATABASE_URL);
        
        const dbUrl = new URL(process.env.DATABASE_URL);
        const connectionConfig = {
            host: dbUrl.hostname,
            user: dbUrl.username,
            password: dbUrl.password,
            database: dbUrl.pathname.substring(1),
            port: dbUrl.port || 3306,
            ssl: { rejectUnauthorized: true },
            // 設定資料庫連線時區為台灣時間
            timezone: '+08:00',
            // 或者使用這個設定
            // timezone: 'Asia/Taipei'
        };
        
        pool = mysql.createPool(connectionConfig);
        console.log('MySQL pool created with timezone: +08:00');
        
        // 設定資料庫會話時區
        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            console.log('Database timezone set to +08:00 (Taiwan time)');
        } finally {
            connection.release();
        }
        
        // 測試連線
        await testDatabaseSchema();
        
    } catch (error) {
        console.error('資料庫連線錯誤:', error);
    }
}

// 測試當前連線的資料庫結構
async function testDatabaseSchema() {
    try {
        if (!pool) {
            console.error('資料庫連線池尚未建立');
            return;
        }
        
        const connection = await pool.getConnection();
        try {
            // 檢查資料庫時區設定
            const [timeZoneResult] = await connection.query('SELECT @@session.time_zone as session_tz, @@global.time_zone as global_tz, NOW() as `current_time`');
            console.log('資料庫時區設定:', timeZoneResult[0]);
            
            // 顯示當前資料庫名稱
            const [dbResult] = await connection.query('SELECT DATABASE() as current_db');
            console.log('當前連線資料庫:', dbResult[0].current_db);
            
            // 檢查所有表
            const [tables] = await connection.query('SHOW TABLES');
            console.log('資料庫中的表:');
            tables.forEach(table => {
                const tableName = Object.values(table)[0];
                console.log(`- ${tableName}`);
            });
            
            // 檢查 orders 表結構（如果存在）
            try {
                const [columns] = await connection.query('SHOW COLUMNS FROM orders');
                console.log('orders 表欄位:');
                columns.forEach(col => {
                    console.log(`- ${col.Field} (${col.Type})`);
                });
                
                const hasTableNumber = columns.some(col => col.Field === 'table_number');
                console.log('是否有 table_number 欄位:', hasTableNumber);
            } catch (err) {
                console.log('orders 表不存在或無法訪問');
            }
            
            // 檢查 member_table 表結構（如果存在）
            try {
                const [memberColumns] = await connection.query('SHOW COLUMNS FROM member_table');
                console.log('member_table 表欄位:');
                memberColumns.forEach(col => {
                    console.log(`- ${col.Field} (${col.Type})`);
                });
            } catch (err) {
                console.log('member_table 表不存在或無法訪問');
            }
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('資料庫測試錯誤:', error);
    }
}

// 健康檢查
app.get('/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        service: 'Beef Noodle Order & Member API', 
        timestamp: new Date().toISOString(),
        taiwan_time: new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })
    });
});

// 獲取所有訂單 - 修正版本，確保包含桌號和正確的時區
app.get('/api/orders', async (req, res) => {
    try {
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            // 確保此連線也使用正確時區
            await connection.query("SET time_zone = '+08:00'");
            
            // 檢查 orders 表是否有 table_number 欄位
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            const hasTableNumber = columns.some(col => col.Field === 'table_number');
            const hasItems = columns.some(col => col.Field === 'items');
            
            let query;
            if (hasTableNumber && hasItems) {
                // 完整版本：包含桌號和訂單詳情
                query = `
                    SELECT 
                        id, 
                        items, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        table_number,
                        CASE 
                            WHEN table_number IS NULL OR table_number = '' THEN '未指定'
                            ELSE table_number 
                        END as display_table_number
                    FROM orders 
                    ORDER BY created_at DESC
                `;
            } else if (hasTableNumber) {
                // 只有桌號沒有items
                query = `
                    SELECT 
                        id, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        table_number,
                        CASE 
                            WHEN table_number IS NULL OR table_number = '' THEN '未指定'
                            ELSE table_number 
                        END as display_table_number
                    FROM orders 
                    ORDER BY created_at DESC
                `;
            } else if (hasItems) {
                // 只有items沒有桌號
                query = `
                    SELECT 
                        id, 
                        items, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        '未指定' as table_number,
                        '未指定' as display_table_number
                    FROM orders 
                    ORDER BY created_at DESC
                `;
            } else {
                // 基本版本
                query = `
                    SELECT 
                        id, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        '未指定' as table_number,
                        '未指定' as display_table_number
                    FROM orders 
                    ORDER BY created_at DESC
                `;
            }
            
            const [rows] = await connection.query(query);
            
            // 為每筆訂單添加格式化的時間和處理items
            const formattedRows = rows.map(row => {
                // 使用資料庫已經轉換好的台灣時間，或者使用原始時間
                const timeToFormat = row.taiwan_time || row.created_at;
                
                const formattedRow = {
                    ...row,
                    // 確保使用正確的時間格式化
                    formatted_time: new Date(timeToFormat).toLocaleString('zh-TW', {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                    }),
                    // 提供 ISO 格式的時間給前端使用
                    created_at: new Date(timeToFormat).toISOString()
                };
                
                // 如果有items欄位，嘗試解析JSON
                if (row.items) {
                    try {
                        formattedRow.parsed_items = JSON.parse(row.items);
                    } catch (e) {
                        console.warn(`訂單 ${row.id} 的items格式錯誤:`, e);
                        formattedRow.parsed_items = [];
                    }
                }
                
                return formattedRow;
            });
            
            console.log(`✅ 成功獲取 ${formattedRows.length} 筆訂單，時區已修正為台灣時間`);
            
            // 記錄第一筆訂單的時間資訊以供除錯
            if (formattedRows.length > 0) {
                console.log('第一筆訂單時間資訊:', {
                    原始時間: formattedRows[0].created_at,
                    格式化時間: formattedRows[0].formatted_time
                });
            }
            
            res.json(formattedRows);
            
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('❌ 讀取訂單錯誤:', error.message);
        res.status(500).json({ 
            message: '讀取訂單失敗', 
            error: error.message 
        });
    }
});

// 獲取特定桌號的訂單
app.get('/api/orders/table/:tableNumber', async (req, res) => {
    try {
        const tableNumber = req.params.tableNumber;
        
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            // 確保此連線也使用正確時區
            await connection.query("SET time_zone = '+08:00'");// 檢查是否有table_number欄位
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            const hasTableNumber = columns.some(col => col.Field === 'table_number');
            
            if (!hasTableNumber) {
                return res.status(400).json({ 
                    message: '此資料庫版本不支援桌號查詢功能' 
                });
            }
            
            const [rows] = await connection.query(`
                SELECT 
                    id, 
                    items, 
                    total_price, 
                    created_at,
                    CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                    table_number
                FROM orders 
                WHERE table_number = ? 
                ORDER BY created_at DESC
            `, [tableNumber]);
            
            const formattedRows = rows.map(row => {
                const timeToFormat = row.taiwan_time || row.created_at;
                return {
                    ...row,
                    formatted_time: new Date(timeToFormat).toLocaleString('zh-TW'),
                    created_at: new Date(timeToFormat).toISOString(),
                    parsed_items: row.items ? JSON.parse(row.items) : []
                };
            });
            
            res.json(formattedRows);
            
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('❌ 讀取特定桌號訂單錯誤:', error.message);
        res.status(500).json({ 
            message: '讀取訂單失敗', 
            error: error.message 
        });
    }
});

// ===== 會員系統 API =====

// 註冊會員
app.post('/api/member/register', async (req, res) => {
    try {
        const { name, phone, password } = req.body;
        if (!name || !phone || !password) {
            return res.status(400).json({ error: '姓名、電話、密碼為必填' });
        }

        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            
            const [exists] = await connection.query('SELECT phone FROM member_table WHERE phone = ?', [phone]);
            if (exists.length > 0) {
                return res.status(409).json({ error: '此電話號碼已註冊' });
            }

            const [result] = await connection.query('INSERT INTO member_table (name, phone, password) VALUES (?, ?, ?)', [name, phone, password]);
            res.status(201).json({
                message: '註冊成功',
                member: {
                    phone: phone,
                    name: name
                }
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('註冊錯誤:', err);
        res.status(500).json({ error: '註冊失敗', details: err.message });
    }
});

// 會員登入
app.post('/api/member/login', async (req, res) => {
    try {
        const { phone, password } = req.body;
        console.log('收到登入請求:', { phone, password: password ? '有密碼' : '無密碼' });
        
        if (!phone || !password) {
            return res.status(400).json({ error: '電話和密碼為必填' });
        }

        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            
            const [rows] = await connection.query('SELECT * FROM member_table WHERE phone = ? AND password = ?', [phone, password]);
            console.log('查詢結果:', rows.length > 0 ? '找到會員' : '未找到會員');
            
            if (rows.length === 0) {
                return res.status(401).json({ error: '帳號或密碼錯誤' });
            }

            const member = rows[0];
            
            // 如果有設定 JWT_SECRET，產生 token
            let token = null;
            if (process.env.JWT_SECRET) {
                token = jwt.sign({ phone: member.phone, name: member.name }, process.env.JWT_SECRET, { expiresIn: '24h' });
            }
            
            res.json({
                message: '登入成功',
                member: {
                    phone: member.phone,
                    name: member.name
                },
                ...(token && { token })
            });
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('登入失敗:', err);
        res.status(500).json({ error: '登入失敗', details: err.message });  
    }
});

// 取得會員資料（用電話號碼）
app.get('/api/member/:phone', async (req, res) => {
    try {
        const memberPhone = req.params.phone;
        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            const [results] = await connection.query('SELECT phone, name FROM member_table WHERE phone = ?', [memberPhone]);
            if (results.length === 0) {
                return res.status(404).json({ error: '找不到會員' });
            }
            res.json(results[0]);
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('查詢會員錯誤:', err);
        res.status(500).json({ error: '資料庫錯誤' });
    }
});

// 更新會員資料
app.put('/api/member/:phone', async (req, res) => {
    try {
        const memberPhone = req.params.phone;
        const { name, phone, password } = req.body;

        const fields = [];
        const values = [];
        if (name) { fields.push('name = ?'); values.push(name); }
        if (phone) { fields.push('phone = ?'); values.push(phone); }
        if (password) { fields.push('password = ?'); values.push(password); }

        if (fields.length === 0) {
            return res.status(400).json({ error: '沒有要更新的資料' });
        }

        values.push(memberPhone);
        const sql = `UPDATE member_table SET ${fields.join(', ')} WHERE phone = ?`;
        
        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            await connection.query(sql, values);
            res.json({ message: '會員資料已更新' });
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('更新會員錯誤:', err);
        res.status(500).json({ error: '更新失敗' });
    }
});// 驗證 token middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.sendStatus(401);

    if (!process.env.JWT_SECRET) {
        return res.status(500).json({ error: 'JWT_SECRET 未設定' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
}

// 取得會員資料 API（需要 token）
app.get('/api/member/profile', authenticateToken, async (req, res) => {
    try {
        const phone = req.user.phone;
        const connection = await pool.getConnection();
        try {
            await connection.query("SET time_zone = '+08:00'");
            const [results] = await connection.query('SELECT phone, name FROM member_table WHERE phone = ?', [phone]);
            if (results.length === 0) return res.status(404).json({ error: '找不到會員' });
            res.json(results[0]);
        } finally {
            connection.release();
        }
    } catch (err) {
        console.error('取得會員資料錯誤:', err);
        res.status(500).json({ error: '伺服器錯誤' });
    }
});

// ===== 訂單系統 API =====

app.get('/api/orders', async (req, res) => {
    try {
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            // 確保此連線也使用正確時區
            await connection.query("SET time_zone = '+08:00'");
            
            // 檢查 orders 表是否有相關欄位
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            const hasTableNumber = columns.some(col => col.Field === 'table_number');
            const hasItems = columns.some(col => col.Field === 'items');
            const hasStatus = columns.some(col => col.Field === 'status');
            const hasCompletedAt = columns.some(col => col.Field === 'completed_at');
            
            // 獲取今天的訂單，並加上每日流水號
            let query;
            if (hasTableNumber && hasItems) {
                query = `
                    SELECT 
                        id, 
                        items, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        table_number,
                        ${hasStatus ? 'status,' : '"pending" as status,'}
                        ${hasCompletedAt ? 'completed_at,' : 'NULL as completed_at,'}
                        CASE 
                            WHEN table_number IS NULL OR table_number = '' THEN '未指定'
                            ELSE table_number 
                        END as display_table_number,
                        ROW_NUMBER() OVER (
                            PARTITION BY DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00'))
                            ORDER BY created_at ASC
                        ) as daily_order_number
                    FROM orders 
                    WHERE DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00')) = CURDATE()
                    ORDER BY created_at DESC
                `;
            } else if (hasTableNumber) {
                query = `
                    SELECT 
                        id, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        table_number,
                        ${hasStatus ? 'status,' : '"pending" as status,'}
                        ${hasCompletedAt ? 'completed_at,' : 'NULL as completed_at,'}
                        CASE 
                            WHEN table_number IS NULL OR table_number = '' THEN '未指定'
                            ELSE table_number 
                        END as display_table_number,
                        ROW_NUMBER() OVER (
                            PARTITION BY DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00'))
                            ORDER BY created_at ASC
                        ) as daily_order_number
                    FROM orders 
                    WHERE DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00')) = CURDATE()
                    ORDER BY created_at DESC
                `;
            } else {
                query = `
                    SELECT 
                        id, 
                        total_price, 
                        created_at,
                        CONVERT_TZ(created_at, @@session.time_zone, '+08:00') as taiwan_time,
                        ${hasStatus ? 'status,' : '"pending" as status,'}
                        ${hasCompletedAt ? 'completed_at,' : 'NULL as completed_at,'}
                        '未指定' as table_number,
                        '未指定' as display_table_number,
                        ROW_NUMBER() OVER (
                            PARTITION BY DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00'))
                            ORDER BY created_at ASC
                        ) as daily_order_number
                    FROM orders 
                    WHERE DATE(CONVERT_TZ(created_at, @@session.time_zone, '+08:00')) = CURDATE()
                    ORDER BY created_at DESC
                `;
            }
            
            const [rows] = await connection.query(query);// 為每筆訂單添加格式化的時間和處理items
            const formattedRows = rows.map(row => {
                const timeToFormat = row.taiwan_time || row.created_at;
                
                const formattedRow = {
                    ...row,
                    formatted_time: new Date(timeToFormat).toLocaleString('zh-TW', {
                        hour: '2-digit',
                        minute: '2-digit'
                    }),
                    created_at: new Date(timeToFormat).toISOString(),
                    is_completed: row.status === 'completed' || row.completed_at !== null
                };
                
                // 如果有items欄位，嘗試解析JSON
                if (row.items) {
                    try {
                        formattedRow.parsed_items = JSON.parse(row.items);
                    } catch (e) {
                        console.warn(`訂單 ${row.id} 的items格式錯誤:`, e);
                        formattedRow.parsed_items = [];
                    }
                }
                
                return formattedRow;
            });
            
            console.log(`✅ 成功獲取今日 ${formattedRows.length} 筆訂單`);
            res.json(formattedRows);
            
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('❌ 讀取訂單錯誤:', error.message);
        res.status(500).json({ 
            message: '讀取訂單失敗', 
            error: error.message 
        });
    }
});

// 新增：標記訂單為完成
app.patch('/api/orders/:id/complete', async (req, res) => {
    try {
        const orderId = req.params.id;
        
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            await connection.query("SET time_zone = '+08:00'");
            
            // 檢查是否有status或completed_at欄位
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            const hasStatus = columns.some(col => col.Field === 'status');
            const hasCompletedAt = columns.some(col => col.Field === 'completed_at');
            
            let updateQuery;
            let params = [];
            
            if (hasStatus && hasCompletedAt) {
                updateQuery = 'UPDATE orders SET status = ?, completed_at = NOW() WHERE id = ?';
                params = ['completed', orderId];
            } else if (hasStatus) {
                updateQuery = 'UPDATE orders SET status = ? WHERE id = ?';
                params = ['completed', orderId];
            } else if (hasCompletedAt) {
                updateQuery = 'UPDATE orders SET completed_at = NOW() WHERE id = ?';
                params = [orderId];
            } else {
                // 如果都沒有這些欄位，可以考慮新增一個簡單的標記方法
                // 這裡我們用一個特殊的table_number後綴來標記完成
                updateQuery = `UPDATE orders SET table_number = CONCAT(IFNULL(table_number, '未指定'), '_COMPLETED') WHERE id = ? AND table_number NOT LIKE '%_COMPLETED'`;
                params = [orderId];
            }
            
            const [result] = await connection.query(updateQuery, params);
            
            if (result.affectedRows === 0) {
                return res.status(404).json({ message: '訂單不存在或已經完成' });
            }
            
            res.json({ 
                message: '訂單已標記為完成',
                order_id: orderId 
            });
            
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('❌ 標記訂單完成錯誤:', error.message);
        res.status(500).json({ 
            message: '標記訂單完成失敗', 
            error: error.message 
        });
    }
});

// 新增：取消訂單完成狀態
app.patch('/api/orders/:id/uncomplete', async (req, res) => {
    try {
        const orderId = req.params.id;
        
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            await connection.query("SET time_zone = '+08:00'");
            
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            const hasStatus = columns.some(col => col.Field === 'status');
            const hasCompletedAt = columns.some(col => col.Field === 'completed_at');
            
            let updateQuery;
            let params = [];
            
            if (hasStatus && hasCompletedAt) {
                updateQuery = 'UPDATE orders SET status = ?, completed_at = NULL WHERE id = ?';
                params = ['pending', orderId];
            } else if (hasStatus) {
                updateQuery = 'UPDATE orders SET status = ? WHERE id = ?';
                params = ['pending', orderId];
            } else if (hasCompletedAt) {
                updateQuery = 'UPDATE orders SET completed_at = NULL WHERE id = ?';
                params = [orderId];
            } else {
                updateQuery = `UPDATE orders SET table_number = REPLACE(table_number, '_COMPLETED', '') WHERE id = ?`;
                params = [orderId];
            }
            
            const [result] = await connection.query(updateQuery, params);
            
            if (result.affectedRows === 0) {
                return res.status(404).json({ message: '訂單不存在' });
            }
            
            res.json({ 
                message: '訂單已取消完成狀態',
                order_id: orderId 
            });
            
        } finally {
            connection.release();
        }
        
    } catch (error) {
        console.error('❌ 取消訂單完成錯誤:', error.message);
        res.status(500).json({ 
            message: '取消訂單完成失敗', 
            error: error.message 
        });
    }
});

app.post('/api/orders', async (req, res) => {
    try {
        console.log('收到訂單資料:', req.body);
        const { items, total_price, table_number } = req.body;
        
        // 驗證必要欄位
        if (!items || !total_price) {
            return res.status(400).json({ 
                message: '訂單品項和總金額為必填' 
            });
        }
        
        if (!pool) {
            throw new Error('資料庫連線池尚未建立');
        }
        
        const connection = await pool.getConnection();
        
        try {
            // 確保此連線使用正確時區
            await connection.query("SET time_zone = '+08:00'");
            
            // 檢查 orders 表結構
            console.log('=== 檢查此連線的 orders 表結構 ===');
            const [columns] = await connection.query('SHOW COLUMNS FROM orders');
            console.log('此連線的 orders 表欄位:');
            columns.forEach(col => {
                console.log(`- ${col.Field} (${col.Type})`);
            });
            
            const hasTableNumber = columns.some(col => col.Field === 'table_number');
            console.log('此連線是否有 table_number 欄位:', hasTableNumber);
            
            let result;
            let orderId;
            
            if (!hasTableNumber) {
                // 如果沒有 table_number 欄位，使用舊的 INSERT 語句
                console.log('⚠️  使用不含 table_number 的 INSERT');
                [result] = await connection.query(
                    'INSERT INTO orders (items, total_price, created_at) VALUES (?, ?, NOW())',
                    [JSON.stringify(items), total_price]
                );
                orderId = result.insertId;
            } else {
                // 如果有 table_number 欄位，使用完整的 INSERT 語句
                console.log('✅ 使用含 table_number 的 INSERT');
                const finalTableNumber = table_number || '未指定';
                [result] = await connection.query(
                    'INSERT INTO orders (items, total_price, created_at, table_number) VALUES (?, ?, NOW(), ?)',
                    [JSON.stringify(items), total_price, finalTableNumber]
                );
                orderId = result.insertId;
                console.log(`📍 訂單已建立，桌號: ${finalTableNumber}`);
            }
            
            console.log('✅ 訂單 ID:', orderId, '- 時間已使用台灣時區儲存');
            
            // 如果有 order_items 表，才插入品項詳情
            try {
                const [tables] = await connection.query("SHOW TABLES LIKE 'order_items'");
                if (tables.length > 0) {
                    console.log('📝 插入訂單品項詳情到 order_items 表');
                    for (const item of items) {
                        console.log('新增訂單品項:', item);
                        await connection.query(
                            'INSERT INTO order_items (order_id, item_name, quantity, custom_options, price, created_at) VALUES (?, ?, ?, ?, ?, NOW())',
                            [
                                orderId, 
                                item.item_name || item.name, 
                                item.quantity || 1, 
                                item.custom_options || '', 
                                item.price || 0
                            ]
                        );
                    }
                }
            } catch (itemError) {
                console.log('⚠️  order_items 表可能不存在，跳過品項插入:', itemError.message);
            }
            
            res.status(200).json({ 
                message: "訂單建立成功", 
                order_id: orderId,
                table_number: table_number || '未指定',
                created_at: new Date().toISOString() // 回傳當前台灣時間
            });
            
        } finally {
            connection.release();
        }
        
    } catch (err) {
        console.error("❌ 新增訂單錯誤：", err);
        res.status(500).json({ 
            message: "送出訂單時發生錯誤", 
            error: err.message
        });
    }
});

// 錯誤處理中間件
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).send('Server Error');
});// 啟動伺服器
async function startServer() {
    await connectToDatabase();
    
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
        console.log(`🚀 牛肉麵訂單 & 會員系統運行於 http://localhost:${PORT}`);
        console.log(`📋 訂單管理 API: http://localhost:${PORT}/api/orders`);
        console.log(`🏪 桌號查詢 API: http://localhost:${PORT}/api/orders/table/{桌號}`);
        console.log(`🕐 系統時區已設定為台灣時間 (UTC+8)`);
    });
}

startServer().catch(console.error);