import axios from "axios";

export async function fetchKudaGoEvents() {
  const response = await axios.get(
    "https://kudago.com/public-api/v1.4/events/",
    {
      params: {
        fields: "id,title,dates,place,price,body_text,images,categories",
        expand: "place",
        page_size: 20,
      },
    }
  );

  return response.data;
}
