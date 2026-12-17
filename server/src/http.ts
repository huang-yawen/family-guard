import type { NextFunction, Request, Response } from 'express';

/** 统一响应结构：{ code: 0 成功；非 0 失败, message, data } */
export function ok(res: Response, data: unknown = null, httpStatus = 200): void {
  res.status(httpStatus).json({ code: 0, message: 'ok', data });
}

export function fail(res: Response, httpStatus: number, message: string, code?: number): void {
  res.status(httpStatus).json({ code: code ?? httpStatus, message, data: null });
}

/** 业务错误：抛出后由全局错误处理器转换为统一失败响应 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/** 包装 async 路由，异常统一交给错误处理器 */
export function h(fn: AsyncRoute) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}
