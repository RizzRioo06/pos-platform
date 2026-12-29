import { prepareImage, type ImagePurpose } from "../shared/imageUpload";
import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface UploadResponse {
  url: string;
  path?: string;
}

export const uploadImage = async (file: File, purpose: ImagePurpose = "item") => {
  const formData = new FormData();
  formData.append("image", await prepareImage(file, purpose));

  const response = await api.post<ApiResponse<UploadResponse>>(
    "/api/v1/uploads/image",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );

  return response.data.data;
};
