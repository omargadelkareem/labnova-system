import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module, Controller, Get, Post, Body, Headers, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const LAB_ID = process.env.LABNOVA_LAB_ID || '';
const DEV_KEY = process.env.LABNOVA_DEV_API_KEY || '';
const isUUID = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const bad = (message: string, status = 400): never => { throw new HttpException({ message }, status); };
function auth(key?: string) {
  if (!DEV_KEY || !isUUID(LAB_ID)) bad('Development API is not configured', 503);
  if (key !== DEV_KEY) bad('Unauthorized', 401);
  return LAB_ID;
}
async function transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await run(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
@Injectable() class LisService {
  async patients(lab: string) { return (await pool.query('SELECT id,patient_code,full_name,date_of_birth,sex,phone,created_at FROM patients WHERE laboratory_id=$1 ORDER BY created_at DESC LIMIT 100', [lab])).rows; }
  async createPatient(lab: string, input: any) {
    if (typeof input?.full_name !== 'string' || input.full_name.trim().length < 2 || input.full_name.length > 180) bad('Invalid patient name');
    if (input?.phone != null && (typeof input.phone !== 'string' || input.phone.length > 30)) bad('Invalid phone');
    if (input?.sex != null && !['male','female','other','unknown'].includes(input.sex)) bad('Invalid sex');
    if (input?.date_of_birth != null && (typeof input.date_of_birth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date_of_birth) || Number.isNaN(Date.parse(input.date_of_birth)))) bad('Invalid date');
    return transaction(async client => {
      const code = 'PAT-' + randomUUID().slice(0,12).toUpperCase();
      const result = await client.query('INSERT INTO patients(laboratory_id,patient_code,full_name,date_of_birth,sex,phone) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [lab,code,input.full_name.trim(),input.date_of_birth || null,input.sex || null,input.phone?.trim() || null]);
      await client.query("INSERT INTO audit_events(laboratory_id,action,entity_type,entity_id) VALUES($1,'patient.created','patient',$2)",[lab,result.rows[0].id]);
      return result.rows[0];
    });
  }
  async tests(lab: string) { return (await pool.query('SELECT id,code,name_en,name_ar,sample_type,active FROM tests WHERE laboratory_id=$1 ORDER BY name_en LIMIT 250',[lab])).rows; }
  async createTest(lab: string, input: any) {
    for (const k of ['code','name_en','sample_type']) if(typeof input?.[k] !== 'string' || !input[k].trim() || input[k].length > 160) bad('Invalid '+k);
    if(input.name_ar != null && (typeof input.name_ar !== 'string' || input.name_ar.length > 160)) bad('Invalid name_ar');
    return transaction(async client => {
      const result = await client.query('INSERT INTO tests(laboratory_id,code,name_en,name_ar,sample_type) VALUES($1,$2,$3,$4,$5) RETURNING *',[lab,input.code.trim(),input.name_en.trim(),input.name_ar?.trim() || null,input.sample_type.trim()]);
      await client.query("INSERT INTO audit_events(laboratory_id,action,entity_type,entity_id) VALUES($1,'test.created','test',$2)",[lab,result.rows[0].id]);
      return result.rows[0];
    });
  }
  async orders(lab: string) { return (await pool.query('SELECT o.id,o.order_number,o.status,o.priority,o.ordered_at,p.full_name AS patient_name,COUNT(ot.id)::int AS test_count FROM orders o JOIN patients p ON p.id=o.patient_id AND p.laboratory_id=o.laboratory_id LEFT JOIN order_tests ot ON ot.order_id=o.id WHERE o.laboratory_id=$1 GROUP BY o.id,p.full_name ORDER BY o.ordered_at DESC LIMIT 100',[lab])).rows; }
  async createOrder(lab: string,input: any) {
    if (!isUUID(input?.branch_id) || !isUUID(input?.patient_id) || !Array.isArray(input?.test_ids) || !input.test_ids.length || input.test_ids.length > 50 || !input.test_ids.every(isUUID) || new Set(input.test_ids).size !== input.test_ids.length) bad('Invalid order fields');
    const priority = input.priority || 'routine'; if (!['routine','urgent','stat'].includes(priority)) bad('Invalid priority');
    return transaction(async client => {
      const check = await client.query('SELECT (SELECT COUNT(*) FROM branches WHERE id=$1 AND laboratory_id=$3)::int AS branches,(SELECT COUNT(*) FROM patients WHERE id=$2 AND laboratory_id=$3)::int AS patients,(SELECT COUNT(*) FROM tests WHERE id=ANY($4::uuid[]) AND laboratory_id=$3 AND active=true)::int AS tests',[input.branch_id,input.patient_id,lab,input.test_ids]);
      if (check.rows[0].branches !== 1 || check.rows[0].patients !== 1 || check.rows[0].tests !== input.test_ids.length) bad('Branch, patient or tests not found in this laboratory');
      const orderNumber = 'LN-'+randomUUID().slice(0,12).toUpperCase();
      const order = await client.query('INSERT INTO orders(laboratory_id,branch_id,patient_id,order_number,priority) VALUES($1,$2,$3,$4,$5) RETURNING *',[lab,input.branch_id,input.patient_id,orderNumber,priority]);
      for(const id of input.test_ids) await client.query('INSERT INTO order_tests(laboratory_id,order_id,test_id) VALUES($1,$2,$3)',[lab,order.rows[0].id,id]);
      await client.query("INSERT INTO audit_events(laboratory_id,action,entity_type,entity_id,metadata) VALUES($1,'order.created','order',$2,$3::jsonb)",[lab,order.rows[0].id,JSON.stringify({test_count:input.test_ids.length})]);
      return order.rows[0];
    });
  }
  async branches(lab: string) { return (await pool.query('SELECT id,name FROM branches WHERE laboratory_id=$1 ORDER BY name',[lab])).rows; }
}
@Controller() class LisController {
  constructor(private readonly lis: LisService) {}
  @Get('health') async health() { try { await pool.query('SELECT 1'); return {status:'ok',service:'labnova-local-api',database:'connected',sync:'not-configured'}; } catch { return {status:'degraded',service:'labnova-local-api',database:'unavailable',sync:'not-configured'}; } }
  @Get('patients') patients(@Headers('x-labnova-dev-key') key?: string) { return this.lis.patients(auth(key)); }
  @Post('patients') createPatient(@Headers('x-labnova-dev-key') key: string,@Body() input: any) { return this.lis.createPatient(auth(key),input); }
  @Get('tests') tests(@Headers('x-labnova-dev-key') key?: string) { return this.lis.tests(auth(key)); }
  @Post('tests') createTest(@Headers('x-labnova-dev-key') key: string,@Body() input: any) { return this.lis.createTest(auth(key),input); }
  @Get('branches') branches(@Headers('x-labnova-dev-key') key?: string) { return this.lis.branches(auth(key)); }
  @Get('orders') orders(@Headers('x-labnova-dev-key') key?: string) { return this.lis.orders(auth(key)); }
  @Post('orders') createOrder(@Headers('x-labnova-dev-key') key: string,@Body() input: any) { return this.lis.createOrder(auth(key),input); }
}
@Module({controllers:[LisController],providers:[LisService]}) class AppModule {}
async function bootstrap() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const app = await NestFactory.create(AppModule);
  await app.listen(Number(process.env.PORT || 3001),'127.0.0.1');
}
bootstrap();
