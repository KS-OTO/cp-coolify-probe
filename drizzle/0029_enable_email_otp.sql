-- email OTP 登录/验证/改密/改邮箱已接入官方 emailOTP 插件与 outbox；
-- 默认启用场景，避免验证码邮件被 worker 以 SCENARIO_DISABLED 置死信。
UPDATE "email_scenarios" SET "enabled" = true WHERE "scenario_key" = 'email_otp';
