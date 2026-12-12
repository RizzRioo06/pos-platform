import { NextFunction, Request, Response } from "express";
import { ZodError, ZodTypeAny } from "zod";
import { ApiError } from "../utils/errors";

type ValidationSchema = {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
};

const formatZodErrors = (error: ZodError): string[] => {
  return error.issues.map((issue) => issue.message);
};

export const validate = (schema: ValidationSchema) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schema.body) {
        req.body = schema.body.parse(req.body) as Request["body"];
      }
      if (schema.params) {
        req.params = schema.params.parse(req.params) as Request["params"];
      }
      if (schema.query) {
        req.query = schema.query.parse(req.query) as Request["query"];
      }
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        next(new ApiError(400, "Validation error", formatZodErrors(error)));
        return;
      }
      next(error as Error);
    }
  };
};
