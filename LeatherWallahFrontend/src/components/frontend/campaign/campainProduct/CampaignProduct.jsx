//import Image from 'next/image'

import Contain from "@/components/common/Contain";
import SingleCampaignClockCounter from "../campaignClock/SingleCampaignClockCounter";
import Link from "next/link";
import { calculatePrice } from "@/utils/helper";

// The server takes the campaign discount off the regular price, not off the
// product's own discount price (order.recompute.ts), so the card must too.
const regularPrice = (item) => {
  const variation = item?.is_variation ? item?.variations : null;
  if (Number(variation?.variation_price) > 0) return variation.variation_price;
  return (
    Number(item?.product_price || 0) +
    Number(variation?.variation_price_delta || 0)
  );
};

const campaignPrice = (entry) =>
  Math.max(
    0,
    calculatePrice(
      regularPrice(entry?.campaign_product),
      entry?.campaign_product_price,
      entry?.campaign_price_type,
    ),
  );

const CampaignProduct = ({ data, currencySymbol }) => {
  // console.log(data?.data?.campaign_products);

  return (
    <div className="w-full  my-10">
      <Contain>
        <div>
          <img
            src={data?.data?.campaign_image}
            alt=""
            srcset=""
            className="w-full h-[350px]"
          />
        </div>
        <div className="bg-primary flex flex-col lg:flex-row justify-between items-center  px-8 py-4 mt-2">
          <div className="flex items-center mt-2 gap-4">
            <h2 className="text-white text-[16px] sm:text-3xl mb-3 sm:mt-0">
              {data?.data?.campaign_title}
            </h2>
          </div>
          <div className="">
            <SingleCampaignClockCounter
              startDate={data?.data?.campaign_start_date}
              endDate={data?.data?.campaign_end_date}
            />
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-4  lg:grid-cols-4 xl:grid-cols-5 gap-5 ">
          {data?.data?.campaign_products?.map((product) => (
            <Link
              href={`/products/${product?.campaign_product?.product_slug}`}
              key={product?.campaign_product?._id}
              className="bg-white   border shadow-md"
            >
              <div className=" px-2 py-5  mb-4 relative ">
                <div className="">
                  <img
                    src={product?.campaign_product?.main_image}
                    alt="name"
                    width={200}
                    height={200}
                    className="w-full h-44 xl:h-52 object-contain rounded"
                  />
                </div>
                <div className="p-3">
                  <h4 className="text-text-Lighter text-[16px]">
                    {product?.campaign_product?.product_name}
                  </h4>
                  <div className="flex items-center justify-between space-x-2 mt-2">
                    <div>
                      <span className="text-lg font-semibold">
                        {currencySymbol}
                        {campaignPrice(product)}
                      </span>
                      {campaignPrice(product) <
                        regularPrice(product?.campaign_product) && (
                        <span className="text-sm ml-2 line-through text-gray-400">
                          {currencySymbol}
                          {regularPrice(product?.campaign_product)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </Contain>
    </div>
  );
};

export default CampaignProduct;
