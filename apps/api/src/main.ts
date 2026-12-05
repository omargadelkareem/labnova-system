import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module, Controller, Get } from '@nestjs/common';
@Controller('health') class HealthController { @Get() status(){return {status:'ok',service:'labnova-local-api',database:'not-configured',sync:'not-configured'};} }
@Module({controllers:[HealthController]}) class AppModule {}
async function bootstrap(){const app=await NestFactory.create(AppModule);await app.listen(Number(process.env.PORT||3001),'127.0.0.1');}
bootstrap();
